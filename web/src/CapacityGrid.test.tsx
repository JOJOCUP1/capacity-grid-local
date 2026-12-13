import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CapacityGrid } from './CapacityGrid'
import { shiftDate, validateRange, type Capacity } from './capacity'

const sample = (weeklyHours = 40): Capacity => ({
  from: '2026-01-05',
  to: '2026-01-09',
  total: 1,
  limit: 50,
  offset: 0,
  weeks: [{ start: '2026-01-05', end: '2026-01-11', working_days: 5 }],
  people: [
    {
      id: 1,
      name: 'Ana Ferreira',
      weekly_hours: weeklyHours,
      weeks: [
        {
          week_start: '2026-01-05',
          allocated_hours: 30,
          capacity_hours: weeklyHours,
          over_allocated: 30 > weeklyHours,
        },
      ],
    },
  ],
})
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('capacity editing', () => {
  it('keeps entered hours and old totals on failure, then refetches all derived values after retry', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(json(sample()))
      .mockResolvedValueOnce(json({ error: 'Could not save capacity.' }, 500))
      .mockResolvedValueOnce(
        json({ id: 1, name: 'Ana Ferreira', weekly_hours: 20 }),
      )
      .mockResolvedValueOnce(json(sample(20)))
    vi.stubGlobal('fetch', fetch)
    render(<CapacityGrid from="2026-01-05" to="2026-01-09" />)
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Edit weekly hours for Ana Ferreira',
      }),
    )
    fireEvent.change(screen.getByLabelText('Weekly capacity (hours)'), {
      target: { value: '20' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save hours' }))
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Your entry is kept',
    )
    expect(
      (screen.getByLabelText('Weekly capacity (hours)') as HTMLInputElement)
        .value,
    ).toBe('20')
    expect(screen.getByText('10h available')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save hours' }))
    expect(await screen.findByText('10h over')).toBeTruthy()
    expect(screen.queryByText('10h available')).toBeNull()
    expect(
      screen.getByRole('button', { name: 'Edit weekly hours for Ana Ferreira' })
        .textContent,
    ).toContain('20h / week')
    expect(fetch.mock.calls[2][1].body).toBe('{"weekly_hours":20}')
    expect(fetch.mock.calls[3][0]).toContain('/api/capacity?')
  })

  it('distinguishes a saved mutation from a failed refresh and hides stale totals until retry', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(json(sample()))
        .mockResolvedValueOnce(
          json({ id: 1, name: 'Ana Ferreira', weekly_hours: 20 }),
        )
        .mockRejectedValueOnce(new Error('Connection interrupted'))
        .mockResolvedValueOnce(json(sample(20))),
    )
    render(<CapacityGrid from="2026-01-05" to="2026-01-09" />)
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Edit weekly hours for Ana Ferreira',
      }),
    )
    fireEvent.change(screen.getByLabelText('Weekly capacity (hours)'), {
      target: { value: '20' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save hours' }))
    expect(
      await screen.findByText('Saved, but the grid couldn’t refresh'),
    ).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Retry loading' }))
    expect(await screen.findByText('10h over')).toBeTruthy()
  })

  it('ignores a late response from an earlier date range', async () => {
    let resolveOld!: (response: Response) => void
    const oldRequest = new Promise<Response>((resolve) => {
      resolveOld = resolve
    })
    const fetch = vi
      .fn()
      .mockReturnValueOnce(oldRequest)
      .mockResolvedValueOnce(json(sample(20)))
    vi.stubGlobal('fetch', fetch)
    const { rerender } = render(
      <CapacityGrid from="2025-12-29" to="2026-01-02" />,
    )
    rerender(<CapacityGrid from="2026-01-05" to="2026-01-09" />)
    expect(await screen.findByText('10h over')).toBeTruthy()
    resolveOld(json(sample()))
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
    expect(screen.getByText('10h over')).toBeTruthy()
    expect(screen.queryByText('10h available')).toBeNull()
  })
})

describe('calendar ranges', () => {
  it('moves calendar dates across year and DST boundaries without local timezone arithmetic', () => {
    expect(shiftDate('2025-12-29', 7)).toBe('2026-01-05')
    expect(shiftDate('2026-03-08', 7)).toBe('2026-03-15')
    expect(shiftDate('2026-01-01', -7)).toBe('2025-12-25')
  })
  it('rejects invalid and reversed dates, allows exactly 731 selected days', () => {
    expect(validateRange('2026-02-29', '2026-03-01')).toBeTruthy()
    expect(validateRange('2026-01-09', '2026-01-05')).toBeTruthy()
    expect(validateRange('2026-01-01', '2028-01-01')).toBeNull()
    expect(validateRange('2026-01-01', '2028-01-02')).toBeTruthy()
  })
})
