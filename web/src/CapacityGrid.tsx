import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ApiError,
  fetchCapacity,
  updateWeeklyHours,
  type CapacityResponse,
  type Person,
  type PersonRow,
  type WeekCell,
} from './api'
import { CapacityInput } from './CapacityInput'
import { formatLong, formatShort } from './dates'

type Props = {
  from: string
  to: string
}

const PAGE_SIZE = 100

type LoadState = { status: 'loading' } | { status: 'ready' } | { status: 'error'; message: string }

// CapacityGrid renders one row per person and one column per week, showing
// how allocated each person is and making over-allocation obvious.
//
// It reads from GET /api/capacity?from=&to= — the response shape is whatever
// you decided on in the API.
//
// A person's weekly hours are editable from the grid. After a save, every
// number that depends on them must be right — without a full page reload.
export function CapacityGrid({ from, to }: Props) {
  const [data, setData] = useState<CapacityResponse | null>(null)
  const [load, setLoad] = useState<LoadState>({ status: 'loading' })
  const [offset, setOffset] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const [staleRows, setStaleRows] = useState<ReadonlySet<number>>(new Set())

  const range = useRef({ from, to })
  const saves = useRef(0)
  const rowRequests = useRef(new Map<number, number>())

  useEffect(() => {
    range.current = { from, to }
  }, [from, to])

  useEffect(() => {
    const controller = new AbortController()
    const savesAtStart = saves.current
    setLoad({ status: 'loading' })
    fetchCapacity({ from, to, limit: PAGE_SIZE, offset }, controller.signal)
      .then((res) => {
        if (saves.current !== savesAtStart) {
          setAttempt((n) => n + 1)
          return
        }
        setData(res)
        setStaleRows(new Set())
        setLoad({ status: 'ready' })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setLoad({ status: 'error', message: errorMessage(err) })
      })
    return () => controller.abort()
  }, [from, to, offset, attempt])

  const markStale = (personId: number, stale: boolean) =>
    setStaleRows((current) => {
      if (current.has(personId) === stale) return current
      const next = new Set(current)
      if (stale) next.add(personId)
      else next.delete(personId)
      return next
    })

  const nextRowRequest = (personId: number) => {
    const id = (rowRequests.current.get(personId) ?? 0) + 1
    rowRequests.current.set(personId, id)
    return id
  }

  const refreshRow = useCallback(async (personId: number) => {
    const request = nextRowRequest(personId)
    const isLatest = () => rowRequests.current.get(personId) === request
    let fresh: CapacityResponse
    try {
      fresh = await fetchCapacity({ ...range.current, person: personId })
    } catch {
      if (isLatest()) markStale(personId, true)
      return
    }
    if (!isLatest()) return
    const row = fresh.people[0]
    if (!row) return
    setData((current) => {
      if (!current || current.from !== fresh.from || current.to !== fresh.to) return current
      return { ...current, people: current.people.map((p) => (p.id === row.id ? row : p)) }
    })
    markStale(personId, false)
  }, [])

  const saveWeeklyHours = useCallback(
    async (personId: number, hours: number) => {
      let saved: Person
      try {
        saved = await updateWeeklyHours(personId, hours)
      } catch (err) {
        throw new Error(`Not saved. ${errorMessage(err)}`)
      }
      saves.current += 1
      nextRowRequest(personId)
      setData((current) =>
        current && {
          ...current,
          people: current.people.map((p) => (p.id === saved.id ? { ...p, weeklyHours: saved.weeklyHours } : p)),
        },
      )
      await refreshRow(personId)
    },
    [refreshRow],
  )

  if (!data) {
    if (load.status === 'error') return <LoadError message={load.message} onRetry={() => setAttempt((n) => n + 1)} />
    return <p className="muted">Loading capacity...</p>
  }

  const overCount = data.people.filter((p) => p.weeks.some(isOver)).length
  const lastShown = Math.min(offset + data.people.length, data.total)

  return (
    <section className="capacity" aria-busy={load.status === 'loading'}>
      <div className="summary">
        <span>
          {formatLong(data.from)} to {formatLong(data.to)}
        </span>
        <span className={overCount > 0 ? 'summary-over' : 'muted'}>
          {overCount === 0 ? 'Nobody on this page is over capacity' : `${overCount} over capacity on this page`}
        </span>
        {load.status === 'loading' && <span className="muted">Updating...</span>}
      </div>

      {load.status === 'error' && <LoadError message={load.message} onRetry={() => setAttempt((n) => n + 1)} />}

      <div className={`table-wrap${load.status === 'loading' ? ' stale' : ''}`}>
        <table>
          <thead>
            <tr>
              <th scope="col" className="person-col">
                Person
              </th>
              <th scope="col" className="hours-col" title="Contract hours. A change applies to every week, past ones too.">
                Hours / week
              </th>
              {data.weeks.map((week) => (
                <th scope="col" key={week} className="week-col">
                  {formatShort(week)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.people.map((person) => (
              <PersonRowView
                key={person.id}
                person={person}
                weeks={data.weeks}
                stale={staleRows.has(person.id)}
                onSave={saveWeeklyHours}
                onRefresh={refreshRow}
              />
            ))}
          </tbody>
        </table>
      </div>

      <div className="pager">
        <button type="button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>
          Previous
        </button>
        <span className="muted">
          {data.total === 0 ? 'No people' : `${offset + 1} to ${lastShown} of ${data.total}`}
        </span>
        <button type="button" disabled={lastShown >= data.total} onClick={() => setOffset(offset + PAGE_SIZE)}>
          Next
        </button>
      </div>
    </section>
  )
}

type RowProps = {
  person: PersonRow
  weeks: string[]
  stale: boolean
  onSave: (personId: number, hours: number) => Promise<void>
  onRefresh: (personId: number) => Promise<void>
}

function PersonRowView({ person, weeks, stale, onSave, onRefresh }: RowProps) {
  return (
    <tr className={stale ? 'row-stale' : undefined}>
      <th scope="row" className="person-col" dir="auto">
        {person.name}
      </th>
      <td className="hours-col">
        <CapacityInput
          label={`Weekly hours for ${person.name}`}
          value={person.weeklyHours}
          onSave={(hours) => onSave(person.id, hours)}
        />
        {stale && (
          <span role="status" className="row-stale-note small">
            Saved, but the numbers in this row are out of date.{' '}
            <button type="button" className="link" onClick={() => onRefresh(person.id)}>
              Refresh
            </button>
          </span>
        )}
      </td>
      {person.weeks.map((cell, i) => (
        <WeekCellView key={weeks[i]} cell={cell} title={`${person.name}, week of ${formatLong(weeks[i])}`} />
      ))}
    </tr>
  )
}

function WeekCellView({ cell, title }: { cell: WeekCell; title: string }) {
  const level = loadLevel(cell)
  const pct = cell.capacity > 0 ? ` (${Math.round((cell.allocated / cell.capacity) * 100)}%)` : ''
  return (
    <td className={`cell cell-${level}`} title={`${title}: ${hours(cell.allocated)}h of ${hours(cell.capacity)}h${pct}`}>
      <span className="allocated">{hours(cell.allocated)}</span>
      <span className="capacity">/{hours(cell.capacity)}</span>
      {level === 'over' && <span className="sr-only"> over capacity</span>}
    </td>
  )
}

export type LoadLevel = 'empty' | 'under' | 'full' | 'over'

export function loadLevel({ allocated, capacity }: WeekCell): LoadLevel {
  if (allocated > capacity) return 'over'
  if (allocated === 0) return 'empty'
  if (allocated === capacity) return 'full'
  return 'under'
}

function isOver(cell: WeekCell) {
  return loadLevel(cell) === 'over'
}

function hours(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1)
}

function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="banner banner-error" role="alert">
      Couldn't load capacity: {message}
      <button type="button" onClick={onRetry}>
        Try again
      </button>
    </div>
  )
}

function errorMessage(err: unknown): string {
  if (err instanceof ApiError || err instanceof Error) return err.message
  return 'Something went wrong'
}
