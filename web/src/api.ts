export type WeekCell = {
  allocated: number
  capacity: number
}

export type PersonRow = {
  id: number
  name: string
  weeklyHours: number
  weeks: WeekCell[]
}

export type CapacityResponse = {
  from: string
  to: string
  weeks: string[]
  total: number
  people: PersonRow[]
}

export type Person = {
  id: number
  name: string
  weeklyHours: number
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

type CapacityQuery = {
  from: string
  to: string
  limit?: number
  offset?: number
  person?: number
}

export function fetchCapacity(query: CapacityQuery, signal?: AbortSignal): Promise<CapacityResponse> {
  const params = new URLSearchParams({ from: query.from, to: query.to })
  if (query.limit !== undefined) params.set('limit', String(query.limit))
  if (query.offset !== undefined) params.set('offset', String(query.offset))
  if (query.person !== undefined) params.set('person', String(query.person))
  return request<CapacityResponse>(`/api/capacity?${params}`, { signal })
}

export function updateWeeklyHours(id: number, weeklyHours: number): Promise<Person> {
  return request<Person>(`/api/people/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ weeklyHours }),
  })
}

async function request<T>(url: string, init: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, init)
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    throw new ApiError("Can't reach the server. Check your connection and try again.", 0)
  }
  if (!res.ok) {
    let message = `Request failed (${res.status})`
    try {
      const body = await res.json()
      if (typeof body?.error === 'string') message = body.error
    } catch {
      // not JSON, keep the generic message
    }
    throw new ApiError(message, res.status)
  }
  return res.json() as Promise<T>
}
