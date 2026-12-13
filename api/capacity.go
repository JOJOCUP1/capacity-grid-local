package main

import (
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"
)

type week struct {
	Start       string `json:"start"`
	End         string `json:"end"`
	WorkingDays int    `json:"working_days"`
}
type person struct {
	ID          int     `json:"id"`
	Name        string  `json:"name"`
	WeeklyHours float64 `json:"weekly_hours"`
}
type personWeek struct {
	WeekStart      string  `json:"week_start"`
	AllocatedHours float64 `json:"allocated_hours"`
	CapacityHours  float64 `json:"capacity_hours"`
	OverAllocated  bool    `json:"over_allocated"`
}
type capacityPerson struct {
	person
	Weeks []personWeek `json:"weeks"`
}
type capacityResponse struct {
	From   string           `json:"from"`
	To     string           `json:"to"`
	Weeks  []week           `json:"weeks"`
	People []capacityPerson `json:"people"`
	Total  int              `json:"total"`
	Limit  int              `json:"limit"`
	Offset int              `json:"offset"`
}

// A single statement gives the roster, its count and allocations one consistent
// snapshot. Page people BEFORE aggregating assignments. Each overlap stays in
// one Monday-based week, so clipping its end to Friday counts weekdays without
// expanding assignments into daily rows. NUMERIC arithmetic precedes conversion
// to JSON numbers; repeated assignment records are deliberately additive.
const capacitySQL = `
WITH filtered_people AS MATERIALIZED (
 SELECT id,name,weekly_hours FROM people
 WHERE $3 = '' OR strpos(lower(name),lower($3)) > 0
), paged_people AS MATERIALIZED (
 SELECT * FROM filtered_people ORDER BY id LIMIT $4 OFFSET $5
), week_bounds AS (
 SELECT d::date AS week_start,
        greatest(d::date,$1::date) AS first_day,
        least(d::date+4,$2::date) AS last_weekday
 FROM generate_series(date_trunc('week',$1::date)::timestamp,
                      date_trunc('week',$2::date)::timestamp,interval '1 week') d
), weeks AS (
 SELECT *,greatest(0,last_weekday-first_day+1) AS working_days FROM week_bounds
), allocated AS (
 SELECT a.person_id,w.week_start,
        sum(a.hours_per_day * greatest(0,least(a.end_date,w.last_weekday)-greatest(a.start_date,w.first_day)+1)) AS hours
 FROM paged_people p JOIN assignments a ON a.person_id=p.id
 JOIN weeks w ON a.start_date <= w.last_weekday AND a.end_date >= w.first_day
 WHERE a.start_date <= $2::date AND a.end_date >= $1::date
 GROUP BY a.person_id,w.week_start
), grid AS (
 SELECT p.id,p.name,p.weekly_hours,w.week_start,
        coalesce(a.hours,0) AS allocated_hours,
        p.weekly_hours*w.working_days/5 AS capacity_hours
 FROM paged_people p CROSS JOIN weeks w
 LEFT JOIN allocated a ON a.person_id=p.id AND a.week_start=w.week_start
)
SELECT totals.total,g.id,g.name,g.weekly_hours::float8,g.week_start,
       g.allocated_hours::float8,g.capacity_hours::float8,
       g.allocated_hours > g.capacity_hours
FROM (SELECT count(*) AS total FROM filtered_people) totals
LEFT JOIN grid g ON true
ORDER BY g.id,g.week_start`

func jsonError(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{"error": message})
}

func calendarWeeks(from, to time.Time) []week {
	monday := from.AddDate(0, 0, -(int(from.Weekday())+6)%7)
	result := make([]week, 0)
	for start := monday; !start.After(to); start = start.AddDate(0, 0, 7) {
		days := 0
		for i := 0; i < 5; i++ {
			d := start.AddDate(0, 0, i)
			if !d.Before(from) && !d.After(to) {
				days++
			}
		}
		result = append(result, week{Start: start.Format(time.DateOnly), End: start.AddDate(0, 0, 6).Format(time.DateOnly), WorkingDays: days})
	}
	return result
}

func (s *server) handleCapacity(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	from, err := time.Parse(time.DateOnly, q.Get("from"))
	if err != nil || from.Year() < 1 {
		jsonError(w, 400, "from must be a date in YYYY-MM-DD format")
		return
	}
	to, err := time.Parse(time.DateOnly, q.Get("to"))
	if err != nil || to.Year() < 1 {
		jsonError(w, 400, "to must be a date in YYYY-MM-DD format")
		return
	}
	if to.Before(from) || to.After(from.AddDate(0, 0, 730)) {
		jsonError(w, 400, "Choose an inclusive date range of 1 to 731 days")
		return
	}
	limit, offset := 50, 0
	if raw := q.Get("limit"); raw != "" {
		limit, err = strconv.Atoi(raw)
		if err != nil || limit < 1 || limit > 100 {
			jsonError(w, 400, "limit must be between 1 and 100")
			return
		}
	}
	if raw := q.Get("offset"); raw != "" {
		offset, err = strconv.Atoi(raw)
		if err != nil || offset < 0 || int64(offset) > 2147483647 {
			jsonError(w, 400, "offset must be a non-negative integer up to 2147483647")
			return
		}
	}
	search := strings.TrimSpace(q.Get("q"))
	if len(search) > 200 {
		jsonError(w, 400, "Search must be at most 200 bytes")
		return
	}
	result := capacityResponse{From: from.Format(time.DateOnly), To: to.Format(time.DateOnly), Weeks: calendarWeeks(from, to), People: make([]capacityPerson, 0), Limit: limit, Offset: offset}
	rows, err := s.db.Query(r.Context(), capacitySQL, result.From, result.To, search, limit, offset)
	if err != nil {
		log.Printf("capacity query: %v", err)
		jsonError(w, 500, "Could not load capacity")
		return
	}
	defer rows.Close()
	for rows.Next() {
		var id *int
		var name *string
		var hours, allocated, capacity *float64
		var start *time.Time
		var over *bool
		if err = rows.Scan(&result.Total, &id, &name, &hours, &start, &allocated, &capacity, &over); err != nil {
			log.Printf("capacity scan: %v", err)
			jsonError(w, 500, "Could not load capacity")
			return
		}
		if id == nil {
			continue
		}
		if len(result.People) == 0 || result.People[len(result.People)-1].ID != *id {
			result.People = append(result.People, capacityPerson{person: person{ID: *id, Name: *name, WeeklyHours: *hours}, Weeks: make([]personWeek, 0, len(result.Weeks))})
		}
		p := &result.People[len(result.People)-1]
		p.Weeks = append(p.Weeks, personWeek{WeekStart: start.Format(time.DateOnly), AllocatedHours: *allocated, CapacityHours: *capacity, OverAllocated: *over})
	}
	if err = rows.Err(); err != nil {
		log.Printf("capacity rows: %v", err)
		jsonError(w, 500, "Could not load capacity")
		return
	}
	writeJSON(w, 200, result)
}
