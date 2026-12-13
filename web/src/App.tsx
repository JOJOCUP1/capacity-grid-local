import { useState, type FormEvent } from 'react'
import { CapacityGrid } from './CapacityGrid'
import { formatDate, shiftDate, validateRange } from './capacity'

const INITIAL_RANGE = { from: '2025-12-29', to: '2026-01-16' }

export function App() {
  const [range, setRange] = useState(INITIAL_RANGE)
  const [draft, setDraft] = useState(INITIAL_RANGE)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)

  function apply(next: typeof range) {
    const message = validateRange(next.from, next.to)
    setError(message)
    if (message) return
    setRange(next)
    setDraft(next)
  }
  function submit(event: FormEvent) {
    event.preventDefault()
    apply(draft)
  }
  function moveWeek(direction: number) {
    apply({
      from: shiftDate(range.from, direction * 7),
      to: shiftDate(range.to, direction * 7),
    })
  }
  function today() {
    const now = new Date()
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
    const monday = shiftDate(date, -((now.getDay() + 6) % 7))
    apply({ from: monday, to: shiftDate(monday, 18) })
  }

  return (
    <div className="app-shell">
      <header className="workspace-header">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </span>
          capacity<span className="brand-dot">.</span>
        </div>
        <span className="workspace-name">Team workspace</span>
      </header>
      <main>
        <div className="page-heading">
          <div>
            <p className="eyebrow">PEOPLE & PLANNING</p>
            <h1>Team capacity</h1>
            <p className="intro">
              See the workload. Make room for what’s next.
            </p>
          </div>
          <div className="view-badge">
            <span aria-hidden="true">▦</span> Weekly overview
          </div>
        </div>
        <section className="capacity-panel" aria-label="Team capacity planning">
          <div className="range-toolbar">
            <div className="range-navigation">
              <div className="arrow-group">
                <button
                  aria-label="Previous week"
                  title="Move back one week"
                  disabled={editing}
                  onClick={() => moveWeek(-1)}
                >
                  ←
                </button>
                <button
                  aria-label="Next week"
                  title="Move forward one week"
                  disabled={editing}
                  onClick={() => moveWeek(1)}
                >
                  →
                </button>
              </div>
              <div>
                <p className="selected-range">
                  {formatDate(range.from, true)} <span>–</span>{' '}
                  {formatDate(range.to, true)}
                </p>
                <p className="muted small">
                  Monday-based weeks · Working days only
                </p>
              </div>
              <button
                className="quiet-button"
                disabled={editing}
                onClick={today}
              >
                Today
              </button>
            </div>
            <form className="range-form" onSubmit={submit} noValidate>
              <label>
                From
                <input
                  type="date"
                  aria-label="From date"
                  required
                  value={draft.from}
                  disabled={editing}
                  onChange={(event) =>
                    setDraft({ ...draft, from: event.target.value })
                  }
                />
              </label>
              <label>
                Through
                <input
                  type="date"
                  aria-label="Through date"
                  required
                  value={draft.to}
                  disabled={editing}
                  onChange={(event) =>
                    setDraft({ ...draft, to: event.target.value })
                  }
                />
              </label>
              <button
                className="secondary-button"
                type="submit"
                disabled={editing}
              >
                Apply range
              </button>
            </form>
          </div>
          {error && (
            <p className="range-error" role="alert">
              {error}
            </p>
          )}
          <CapacityGrid
            from={range.from}
            to={range.to}
            onEditingChange={setEditing}
          />
        </section>
        <footer className="page-footer">
          <span>Built for a balanced week.</span>
          <span>Capacity is shared across all projects.</span>
        </footer>
      </main>
    </div>
  )
}
