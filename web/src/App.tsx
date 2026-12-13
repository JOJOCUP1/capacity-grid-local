import { useState } from 'react'
import { CapacityGrid } from './CapacityGrid'
import { RangePicker, type Range } from './RangePicker'

// The range the grid loads. Widen it if you want to see more.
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
