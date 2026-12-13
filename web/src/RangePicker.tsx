import { addDays, startOfWeek, today } from './dates'

export type Range = { from: string; to: string }

type Props = {
  range: Range
  onChange: (range: Range) => void
}

const MAX_DAYS = 2 * 365 + 1

export function RangePicker({ range, onChange }: Props) {
  const shift = (days: number) => onChange({ from: addDays(range.from, days), to: addDays(range.to, days) })

  const jumpToThisWeek = () => {
    const length = daysBetween(range.from, range.to)
    const from = startOfWeek(today())
    onChange({ from, to: addDays(from, length) })
  }

  const setFrom = (from: string) => {
    if (!from) return
    let to = range.to
    if (from > to) to = addDays(from, 6)
    else if (to > addDays(from, MAX_DAYS - 1)) to = addDays(from, MAX_DAYS - 1)
    onChange({ from, to })
  }

  const setTo = (to: string) => {
    if (!to) return
    onChange({ from: to < range.from ? addDays(to, -6) : range.from, to })
  }

  return (
    <div className="range-picker">
      <button type="button" onClick={() => shift(-7)} aria-label="Previous week">
        ← Prev week
      </button>
      <button type="button" onClick={jumpToThisWeek}>
        This week
      </button>
      <button type="button" onClick={() => shift(7)} aria-label="Next week">
        Next week →
      </button>
      <label>
        From
        <input type="date" value={range.from} max={range.to} onChange={(e) => setFrom(e.target.value)} />
      </label>
      <label>
        To
        <input
          type="date"
          value={range.to}
          min={range.from}
          max={addDays(range.from, MAX_DAYS - 1)}
          onChange={(e) => setTo(e.target.value)}
        />
      </label>
    </div>
  )
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)
}
