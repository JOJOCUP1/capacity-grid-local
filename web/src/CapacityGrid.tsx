import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  formatDate,
  hours,
  requestJSON,
  type Allocation,
  type Capacity,
  type Person,
} from './capacity'

type Props = {
  from: string
  to: string
  onEditingChange?: (editing: boolean) => void
}
type Editor = { person: Person; value: string; error: string }
type Result = { key: string; data?: Capacity; error?: string }
const PAGE_SIZE = 50

function AllocationCell({ value }: { value: Allocation }) {
  const {
    allocated_hours: allocated,
    capacity_hours: capacity,
    over_allocated: over,
  } = value
  const full = !over && allocated > 0 && allocated === capacity
  const difference = Math.abs(capacity - allocated)
  // Preserve the API's exact numeric comparison even when a label rounds.
  const differenceLabel =
    (over || difference > 0) && difference < 0.01 ? '<0.01' : hours(difference)
  const detail = over
    ? `${differenceLabel}h over`
    : full
      ? 'At capacity'
      : `${differenceLabel}h available`
  const ratio =
    capacity > 0
      ? Math.min(100, (allocated / capacity) * 100)
      : allocated > 0
        ? 100
        : 0
  return (
    <td
      className={`allocation-cell ${over ? 'over' : full ? 'full' : 'available'}`}
    >
      <div className="allocation-value">
        <strong>
          {hours(allocated)}
          <span>h</span>
        </strong>
        <span className="capacity-value"> / {hours(capacity)}h</span>
        {over && (
          <span className="over-icon" aria-hidden="true">
            !
          </span>
        )}
      </div>
      <div className="allocation-bar" aria-hidden="true">
        <span style={{ width: `${ratio}%` }} />
      </div>
      <div className="allocation-detail">{detail}</div>
    </td>
  )
}

export function CapacityGrid({ from, to, onEditingChange }: Props) {
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [offset, setOffset] = useState(0)
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<Result>({ key: '' })
  const [editor, setEditor] = useState<Editor | null>(null)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const focusPerson = useRef<number | null>(null)
  const editButtons = useRef(new Map<number, HTMLButtonElement>())
  const previousRange = useRef(`${from}:${to}`)
  const rangeKey = `${from}:${to}`
  const effectiveOffset = previousRange.current === rangeKey ? offset : 0
  const params = new URLSearchParams({
    from,
    to,
    limit: String(PAGE_SIZE),
    offset: String(effectiveOffset),
    q: query,
  })
  const url = `/api/capacity?${params}`
  const key = `${url}:${revision}`
  const current = result.key === key ? result : null
  const data = current?.data
  const loadError = current?.error
  const locked = editor !== null || saving

  useEffect(() => {
    if (previousRange.current !== rangeKey) {
      previousRange.current = rangeKey
      setOffset(0)
      setNotice('')
    }
  }, [rangeKey])
  useEffect(() => {
    onEditingChange?.(locked)
  }, [locked, onEditingChange])
  useEffect(() => {
    const controller = new AbortController()
    requestJSON<Capacity>(url, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setResult({ key, data })
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setResult({
            key,
            error:
              error instanceof Error
                ? error.message
                : 'Could not load capacity.',
          })
      })
    return () => controller.abort()
  }, [url, key])
  useEffect(() => {
    if (data && focusPerson.current !== null) {
      editButtons.current.get(focusPerson.current)?.focus()
      focusPerson.current = null
    }
  }, [data, editor])

  function searchPeople(event: FormEvent) {
    event.preventDefault()
    setQuery(search.trim())
    setOffset(0)
    setNotice('')
  }
  function cancelEdit() {
    if (!editor || saving) return
    focusPerson.current = editor.person.id
    setEditor(null)
  }
  async function save(event: FormEvent) {
    event.preventDefault()
    if (!editor || saving) return
    const weeklyHours = Number(editor.value)
    if (
      !editor.value.trim() ||
      !Number.isFinite(weeklyHours) ||
      weeklyHours < 0 ||
      weeklyHours > 168
    ) {
      setEditor({ ...editor, error: 'Enter weekly hours between 0 and 168.' })
      return
    }
    setSaving(true)
    setEditor({ ...editor, error: '' })
    try {
      await requestJSON<Person>(`/api/people/${editor.person.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ weekly_hours: weeklyHours }),
      })
      focusPerson.current = editor.person.id
      setNotice(`Weekly capacity saved for ${editor.person.name}.`)
      setEditor(null)
      // Invalidate immediately and refetch so the API owns every capacity calculation.
      setRevision((value) => value + 1)
    } catch (error) {
      setEditor({
        ...editor,
        error: `${error instanceof Error ? error.message : 'Save could not be confirmed.'} Your entry is kept; try saving again.`,
      })
    } finally {
      setSaving(false)
    }
  }

  const overPeople =
    data?.people.filter((person) =>
      person.weeks.some((week) => week.over_allocated),
    ).length ?? 0
  const allocated =
    data?.people.reduce(
      (sum, person) =>
        sum + person.weeks.reduce((sum, week) => sum + week.allocated_hours, 0),
      0,
    ) ?? 0
  const capacity =
    data?.people.reduce(
      (sum, person) =>
        sum + person.weeks.reduce((sum, week) => sum + week.capacity_hours, 0),
      0,
    ) ?? 0

  return (
    <div className="grid-content">
      <div className="grid-toolbar">
        <form className="search-form" onSubmit={searchPeople} role="search">
          <span className="search-icon" aria-hidden="true">
            ⌕
          </span>
          <input
            type="search"
            aria-label="Search people"
            placeholder="Find a team member…"
            value={search}
            disabled={locked}
            onChange={(event) => setSearch(event.target.value)}
          />
          <button type="submit" disabled={locked}>
            Search
          </button>
          {query && (
            <button
              type="button"
              className="clear-search"
              disabled={locked}
              onClick={() => {
                setSearch('')
                setQuery('')
                setOffset(0)
              }}
            >
              Clear
            </button>
          )}
        </form>
        <div className="legend" aria-label="Allocation legend">
          <span>
            <i className="legend-dot available-dot" />
            Available
          </span>
          <span>
            <i className="legend-dot full-dot" />
            At capacity
          </span>
          <span>
            <i className="legend-dot over-dot" />
            Over capacity
          </span>
        </div>
      </div>
      {notice && (
        <p className="save-notice" role="status">
          ✓ {notice}
        </p>
      )}
      {loadError ? (
        <div className="empty-state" role="alert">
          <span className="state-icon">!</span>
          <h2>
            {notice
              ? 'Saved, but the grid couldn’t refresh'
              : 'Capacity couldn’t be loaded'}
          </h2>
          <p>{loadError}</p>
          <button
            className="primary-button"
            onClick={() => setRevision((value) => value + 1)}
          >
            Retry loading
          </button>
        </div>
      ) : !data ? (
        <div className="loading-state" role="status">
          <div className="loading-line" />
          <div className="loading-line" />
          <div className="loading-line" />
          <p>Loading team capacity…</p>
        </div>
      ) : data.people.length === 0 ? (
        <div className="empty-state">
          <span className="state-icon">⌕</span>
          <h2>No people found</h2>
          <p>
            {query
              ? `No names match “${query}”. Try a different name.`
              : 'There are no people on this page.'}
          </p>
          {query && (
            <button
              className="secondary-button"
              onClick={() => {
                setSearch('')
                setQuery('')
                setOffset(0)
              }}
            >
              Show everyone
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="page-summary" aria-label="Summary for this page">
            <div>
              <span className="summary-label">PEOPLE ON THIS PAGE</span>
              <strong>
                {data.people.length}
                <small> / {data.total}</small>
              </strong>
            </div>
            <div className={overPeople ? 'summary-over' : ''}>
              <span className="summary-label">OVER CAPACITY</span>
              <strong>
                {overPeople}
                <small> {overPeople === 1 ? 'person' : 'people'}</small>
              </strong>
            </div>
            <div>
              <span className="summary-label">ALLOCATED HOURS</span>
              <strong>
                {hours(allocated)}
                <small>h</small>
              </strong>
            </div>
            <div>
              <span className="summary-label">CAPACITY HOURS</span>
              <strong>
                {hours(capacity)}
                <small>h</small>
              </strong>
            </div>
          </div>
          <div
            className="grid-scroll"
            tabIndex={0}
            role="region"
            aria-label="Weekly capacity grid, scroll to see more people and weeks"
          >
            <table>
              <caption className="sr-only">
                Allocated hours compared with capacity, {from} through {to}.
                Totals include only selected Monday to Friday dates.
              </caption>
              <thead>
                <tr>
                  <th scope="col" className="person-column">
                    <span>Team member</span>
                    <small>Edit their regular weekly hours</small>
                  </th>
                  {data.weeks.map((week) => (
                    <th scope="col" key={week.start}>
                      <span className="week-title">
                        {formatDate(week.start)}{' '}
                        <span className="muted">–</span> {formatDate(week.end)}
                      </span>
                      <small>
                        {week.working_days} working{' '}
                        {week.working_days === 1 ? 'day' : 'days'}
                        {week.working_days < 5 ? ' · partial week' : ''}
                      </small>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.people.map((person) => (
                  <tr key={person.id}>
                    <th scope="row" className="person-column">
                      <div className="person-info">
                        <span
                          className={`avatar avatar-${person.id % 5}`}
                          aria-hidden="true"
                        >
                          {person.name
                            .split(' ')
                            .map((part) => part[0])
                            .slice(0, 2)
                            .join('')}
                        </span>
                        <div className="person-label">
                          <span className="person-name">{person.name}</span>
                          <button
                            ref={(element) => {
                              if (element)
                                editButtons.current.set(person.id, element)
                              else editButtons.current.delete(person.id)
                            }}
                            className="edit-button"
                            aria-label={`Edit weekly hours for ${person.name}`}
                            disabled={locked}
                            onClick={() => {
                              setNotice('')
                              setEditor({
                                person,
                                value: String(person.weekly_hours),
                                error: '',
                              })
                            }}
                          >
                            {hours(person.weekly_hours)}h / week{' '}
                            <span aria-hidden="true">Edit</span>
                          </button>
                        </div>
                      </div>
                      {editor?.person.id === person.id && (
                        <form
                          className="capacity-editor"
                          onSubmit={save}
                          onKeyDown={(event) => {
                            if (event.key === 'Escape') cancelEdit()
                          }}
                          noValidate
                        >
                          <label htmlFor={`hours-${person.id}`}>
                            Weekly capacity (hours)
                          </label>
                          <input
                            id={`hours-${person.id}`}
                            type="number"
                            min="0"
                            max="168"
                            step="any"
                            autoFocus
                            disabled={saving}
                            value={editor.value}
                            aria-invalid={Boolean(editor.error)}
                            aria-describedby={`edit-hint-${person.id}${editor.error ? ` edit-error-${person.id}` : ''}`}
                            onChange={(event) =>
                              setEditor({
                                ...editor,
                                value: event.target.value,
                                error: '',
                              })
                            }
                          />
                          <p id={`edit-hint-${person.id}`}>
                            Applies to all weeks, including past dates.
                          </p>
                          {editor.error && (
                            <p
                              id={`edit-error-${person.id}`}
                              className="edit-error"
                              role="alert"
                            >
                              {editor.error}
                            </p>
                          )}
                          <div className="edit-actions">
                            <button
                              className="primary-button"
                              type="submit"
                              disabled={saving}
                            >
                              {saving ? 'Saving…' : 'Save hours'}
                            </button>
                            <button
                              type="button"
                              className="quiet-button"
                              disabled={saving}
                              onClick={cancelEdit}
                            >
                              Cancel
                            </button>
                          </div>
                        </form>
                      )}
                    </th>
                    {person.weeks.map((week) => (
                      <AllocationCell key={week.week_start} value={week} />
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="grid-footer">
            <p>
              Showing{' '}
              <strong>
                {data.offset + 1}–{data.offset + data.people.length}
              </strong>{' '}
              of <strong>{data.total}</strong> people
              {query ? ` matching “${query}”` : ''}
            </p>
            <div className="pagination">
              <button
                disabled={locked || data.offset === 0}
                onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
              >
                ← Previous
              </button>
              <span>
                Page {Math.floor(data.offset / PAGE_SIZE) + 1} of{' '}
                {Math.ceil(data.total / PAGE_SIZE)}
              </span>
              <button
                disabled={
                  locked || data.offset + data.people.length >= data.total
                }
                onClick={() => setOffset(offset + PAGE_SIZE)}
              >
                Next →
              </button>
            </div>
          </div>
        </>
      )}
      <p className="grid-note">
        <span aria-hidden="true">ⓘ</span> Each cell shows allocated / capacity
        hours. Partial weeks use only the selected working days.
      </p>
    </div>
  )
}
