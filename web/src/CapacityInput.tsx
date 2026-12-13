import { useEffect, useId, useState } from 'react'

type Props = {
  label: string
  value: number
  onSave: (hours: number) => Promise<void>
}

type State = { status: 'idle' } | { status: 'saving' } | { status: 'error'; message: string }

// Saves on Enter or blur, Escape puts the saved value back. On a failed save
// the typed value stays in the box with the reason underneath, so the manager
// can fix it or retry. The grid keeps showing what the server has.
export function CapacityInput({ label, value, onSave }: Props) {
  const [draft, setDraft] = useState(String(value))
  const [state, setState] = useState<State>({ status: 'idle' })
  const errorId = useId()

  useEffect(() => {
    setDraft(String(value))
  }, [value])

  const save = async () => {
    if (state.status === 'saving') return
    const hours = Number(draft)
    if (draft.trim() === '' || !Number.isFinite(hours)) {
      setState({ status: 'error', message: 'Not saved. Enter a number of hours.' })
      return
    }
    if (hours === value) {
      setState({ status: 'idle' })
      return
    }
    setState({ status: 'saving' })
    try {
      await onSave(hours)
      setState({ status: 'idle' })
    } catch (err) {
      setState({ status: 'error', message: err instanceof Error ? err.message : 'Not saved.' })
    }
  }

  const revert = () => {
    setDraft(String(value))
    setState({ status: 'idle' })
  }

  return (
    <div className={`hours-input hours-input-${state.status}`}>
      <input
        type="number"
        inputMode="decimal"
        min={0}
        step={1}
        aria-label={label}
        aria-invalid={state.status === 'error'}
        aria-describedby={state.status === 'error' ? errorId : undefined}
        value={draft}
        disabled={state.status === 'saving'}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            void save()
          } else if (e.key === 'Escape') {
            revert()
          }
        }}
      />
      {state.status === 'saving' && <span className="muted small">Saving...</span>}
      {state.status === 'error' && (
        <span id={errorId} role="alert" className="hours-error small">
          {state.message}{' '}
          <button type="button" className="link" onMouseDown={(e) => e.preventDefault()} onClick={revert}>
            Undo
          </button>
        </span>
      )}
    </div>
  )
}
