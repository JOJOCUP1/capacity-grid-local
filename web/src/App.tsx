import { useState } from 'react'
import { CapacityGrid } from './CapacityGrid'
import { RangePicker, type Range } from './RangePicker'

// Starts on the weeks around new year, that's where the seed has its
// interesting cases. "This week" in the picker jumps to today.
const INITIAL_RANGE: Range = { from: '2025-12-29', to: '2026-01-16' }

export function App() {
  const [range, setRange] = useState<Range>(INITIAL_RANGE)

  return (
    <main>
      <h1>Team capacity</h1>
      <RangePicker range={range} onChange={setRange} />
      <CapacityGrid from={range.from} to={range.to} />
    </main>
  )
}
