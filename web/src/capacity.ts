export type Week = { start: string; end: string; working_days: number }
export type Allocation = {
  week_start: string
  allocated_hours: number
  capacity_hours: number
  over_allocated: boolean
}
export type Person = {
  id: number
  name: string
  weekly_hours: number
  weeks: Allocation[]
}
export type Capacity = {
  from: string
  to: string
  weeks: Week[]
  people: Person[]
  total: number
  limit: number
  offset: number
}

const DAY = 86_400_000
export function shiftDate(value: string, days: number) {
  return new Date(Date.parse(`${value}T00:00:00Z`) + days * DAY)
    .toISOString()
    .slice(0, 10)
}
export function validateRange(from: string, to: string): string | null {
  const valid = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000'))
      return false
    const time = Date.parse(`${value}T00:00:00Z`)
    return (
      Number.isFinite(time) &&
      new Date(time).toISOString().slice(0, 10) === value
    )
  }
  if (!valid(from) || !valid(to)) return 'Choose a valid start and end date.'
  if (to < from) return 'The end date must be on or after the start date.'
  if ((Date.parse(to) - Date.parse(from)) / DAY >= 731)
    return 'Choose a range of 731 days or fewer (up to two years).'
  return null
}
export function formatDate(value: string, year = false) {
  return new Date(`${value}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(year ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  })
}
export function hours(value: number) {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(
    value,
  )
}
export async function requestJSON<T>(
  url: string,
  options?: RequestInit,
): Promise<T> {
  const response = await fetch(url, options)
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new Error(
      body?.error || `Request failed (${response.status}). Please try again.`,
    )
  }
  return response.json() as Promise<T>
}
