import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CapacityResponse } from './api'
import { CapacityGrid, loadLevel } from './CapacityGrid'

const page: CapacityResponse = {
  from: '2026-01-05',
  to: '2026-01-11',
  weeks: ['2026-01-05'],
  total: 2,
  people: [
    { id: 4, name: 'Dee Okafor', weeklyHours: 40, weeks: [{ allocated: 45, capacity: 40 }] },
    { id: 5, name: 'Eli Nakamura', weeklyHours: 0, weeks: [{ allocated: 20, capacity: 0 }] },
  ],
}

function json(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))
}

function rowFor(name: string) {
  return screen.getByText(name).closest('tr')!
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('loadLevel', () => {
  it('treats any allocation against zero capacity as over', () => {
    expect(loadLevel({ allocated: 20, capacity: 0 })).toBe('over')
    expect(loadLevel({ allocated: 0, capacity: 0 })).toBe('empty')
    expect(loadLevel({ allocated: 40, capacity: 40 })).toBe('full')
    expect(loadLevel({ allocated: 45, capacity: 40 })).toBe('over')
  })
})

describe('editing weekly hours', () => {
  it('refreshes the edited row from the server after a save', async () => {
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') return json({ id: 5, name: 'Eli Nakamura', weeklyHours: 24 })
      if (url.includes('person=5')) {
        return json({
          ...page,
          total: 1,
          people: [{ id: 5, name: 'Eli Nakamura', weeklyHours: 24, weeks: [{ allocated: 20, capacity: 24 }] }],
        })
      }
      return json(page)
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<CapacityGrid from="2026-01-05" to="2026-01-11" />)
    const input = await screen.findByLabelText('Weekly hours for Eli Nakamura')
    expect(within(rowFor('Eli Nakamura')).getByText('20').closest('td')).toHaveClass('cell-over')

    fireEvent.change(input, { target: { value: '24' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    await waitFor(() => expect(within(rowFor('Eli Nakamura')).getByText('/24')).toBeInTheDocument())
    expect(within(rowFor('Eli Nakamura')).getByText('20').closest('td')).toHaveClass('cell-under')
    expect(fetchMock).toHaveBeenCalledWith('/api/people/5', expect.objectContaining({ method: 'PATCH' }))
  })

  it('keeps the old numbers and shows why when a save fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) =>
        init?.method === 'PATCH' ? json({ error: 'hours per week must be between 0 and 168' }, 400) : json(page),
      ),
    )

    render(<CapacityGrid from="2026-01-05" to="2026-01-11" />)
    const input = await screen.findByLabelText('Weekly hours for Dee Okafor')

    fireEvent.change(input, { target: { value: '500' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(await screen.findByRole('alert')).toHaveTextContent('Not saved. hours per week must be between 0 and 168')
    expect(input).toHaveValue(500)
    expect(within(rowFor('Dee Okafor')).getByText('/40')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(input).toHaveValue(40)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows the saved hours when the range changes while a save is in flight', async () => {
    let serverHours = 0
    let finishSave = () => {}
    const pageFor = (url: string): CapacityResponse => {
      const from = new URL(url, 'http://x').searchParams.get('from')!
      const week = from < '2026-01-12' ? '2026-01-05' : '2026-01-12'
      return {
        from: week,
        to: week === '2026-01-05' ? '2026-01-11' : '2026-01-18',
        weeks: [week],
        total: 1,
        people: [{ id: 5, name: 'Eli Nakamura', weeklyHours: serverHours, weeks: [{ allocated: 20, capacity: serverHours }] }],
      }
    }
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        if (init?.method === 'PATCH') {
          return new Promise<Response>((resolve) => {
            finishSave = () => {
              serverHours = 24
              resolve(new Response(JSON.stringify({ id: 5, name: 'Eli Nakamura', weeklyHours: 24 }), { status: 200 }))
            }
          })
        }
        return json(pageFor(url))
      }),
    )

    const { rerender } = render(<CapacityGrid from="2026-01-05" to="2026-01-11" />)
    const input = await screen.findByLabelText('Weekly hours for Eli Nakamura')
    fireEvent.change(input, { target: { value: '24' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    rerender(<CapacityGrid from="2026-01-12" to="2026-01-18" />)
    await screen.findByText('12 Jan')
    finishSave()

    await waitFor(() => expect(within(rowFor('Eli Nakamura')).getByText('/24')).toBeInTheDocument())
    expect(screen.getByLabelText('Weekly hours for Eli Nakamura')).toHaveValue(24)
  })

  it('keeps the saved value and offers a refresh when the save works but the reload fails', async () => {
    let reloadWorks = false
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        if (init?.method === 'PATCH') return json({ id: 5, name: 'Eli Nakamura', weeklyHours: 24 })
        if (url.includes('person=5')) {
          if (!reloadWorks) return Promise.reject(new TypeError('network down'))
          return json({
            ...page,
            total: 1,
            people: [{ id: 5, name: 'Eli Nakamura', weeklyHours: 24, weeks: [{ allocated: 20, capacity: 24 }] }],
          })
        }
        return json(page)
      }),
    )

    render(<CapacityGrid from="2026-01-05" to="2026-01-11" />)
    const input = await screen.findByLabelText('Weekly hours for Eli Nakamura')
    fireEvent.change(input, { target: { value: '24' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(await screen.findByRole('status')).toHaveTextContent('Saved, but the numbers in this row are out of date')
    expect(input).toHaveValue(24)
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument()

    reloadWorks = true
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))

    await waitFor(() => expect(within(rowFor('Eli Nakamura')).getByText('/24')).toBeInTheDocument())
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('ignores a slow refresh that finishes after a newer save', async () => {
    let rowCalls = 0
    let finishSlowRefresh = () => {}
    const rowWith = (hours: number) =>
      new Response(
        JSON.stringify({
          ...page,
          total: 1,
          people: [{ id: 5, name: 'Eli Nakamura', weeklyHours: hours, weeks: [{ allocated: 20, capacity: hours }] }],
        }),
        { status: 200 },
      )
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        if (init?.method === 'PATCH') {
          const { weeklyHours } = JSON.parse(String(init.body))
          return json({ id: 5, name: 'Eli Nakamura', weeklyHours })
        }
        if (url.includes('person=5')) {
          rowCalls += 1
          if (rowCalls === 1) return Promise.reject(new TypeError('network down'))
          if (rowCalls === 2) return new Promise<Response>((resolve) => (finishSlowRefresh = () => resolve(rowWith(24))))
          return Promise.resolve(rowWith(32))
        }
        return json(page)
      }),
    )

    render(<CapacityGrid from="2026-01-05" to="2026-01-11" />)
    const input = await screen.findByLabelText('Weekly hours for Eli Nakamura')
    fireEvent.change(input, { target: { value: '24' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.click(await screen.findByRole('button', { name: 'Refresh' }))

    fireEvent.change(input, { target: { value: '32' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(within(rowFor('Eli Nakamura')).getByText('/32')).toBeInTheDocument())

    finishSlowRefresh()
    await new Promise((r) => setTimeout(r, 20))
    expect(within(rowFor('Eli Nakamura')).getByText('/32')).toBeInTheDocument()
    expect(input).toHaveValue(32)
  })
})

