// Dates travel as YYYY-MM-DD strings. Everything here works in UTC so the
// browser's time zone can't shift a day.

export function parseDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}

export function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10)
}

export function addDays(iso: string, days: number): string {
  const d = parseDate(iso)
  d.setUTCDate(d.getUTCDate() + days)
  return formatDate(d)
}

export function startOfWeek(iso: string): string {
  const offset = (parseDate(iso).getUTCDay() + 6) % 7
  return addDays(iso, -offset)
}

export function today(): string {
  const now = new Date()
  return formatDate(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())))
}

const shortDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const longDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

export function formatShort(iso: string): string {
  return shortDate.format(parseDate(iso))
}

export function formatLong(iso: string): string {
  return longDate.format(parseDate(iso))
}
