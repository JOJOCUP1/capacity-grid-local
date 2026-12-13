package main

import (
	"errors"
	"net/http"
	"strconv"
	"time"
)

const (
	dateLayout      = "2006-01-02"
	maxWeeks        = 53
	defaultPageSize = 100
	maxPageSize     = 500
)

type capacityResponse struct {
	From   string        `json:"from"`
	To     string        `json:"to"`
	Weeks  []string      `json:"weeks"`
	Total  int           `json:"total"`
	People []personWeeks `json:"people"`
}

type personWeeks struct {
	ID          int        `json:"id"`
	Name        string     `json:"name"`
	WeeklyHours float64    `json:"weeklyHours"`
	Weeks       []weekCell `json:"weeks"`
}

type weekCell struct {
	Allocated float64 `json:"allocated"`
	Capacity  float64 `json:"capacity"`
}

type dateRange struct {
	from, to time.Time // from is a Monday, to is the Sunday of the last week
}

func (r dateRange) weeks() []time.Time {
	var out []time.Time
	for w := r.from; !w.After(r.to); w = w.AddDate(0, 0, 7) {
		out = append(out, w)
	}
	return out
}

// parseRange widens from/to to whole weeks, Monday to Sunday.
func parseRange(fromStr, toStr string) (dateRange, error) {
	if fromStr == "" || toStr == "" {
		return dateRange{}, errors.New("from and to are required (YYYY-MM-DD)")
	}
	from, err := time.Parse(dateLayout, fromStr)
	if err != nil {
		return dateRange{}, errors.New("from must be YYYY-MM-DD")
	}
	to, err := time.Parse(dateLayout, toStr)
	if err != nil {
		return dateRange{}, errors.New("to must be YYYY-MM-DD")
	}
	if to.Before(from) {
		return dateRange{}, errors.New("to is before from")
	}
	r := dateRange{from: weekStart(from), to: weekStart(to).AddDate(0, 0, 6)}
	if n := len(r.weeks()); n > maxWeeks {
		return dateRange{}, errors.New("range is too long, max " + strconv.Itoa(maxWeeks) + " weeks")
	}
	return r, nil
}

func weekStart(d time.Time) time.Time {
	offset := (int(d.Weekday()) + 6) % 7 // Monday = 0
	return d.AddDate(0, 0, -offset)
}

// weeklyCapacity decides what a person can take on in a given week. For now
// it's their contract hours. Holidays or time off would go here.
func weeklyCapacity(weeklyHours float64, week time.Time) float64 {
	return weeklyHours
}

// handleCapacity serves GET /api/capacity?from=YYYY-MM-DD&to=YYYY-MM-DD
//
// Optional: limit/offset page through people (ordered by name), person=ID
// returns a single row, which the grid uses to refresh after an edit.
func (s *server) handleCapacity(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()

	rng, err := parseRange(q.Get("from"), q.Get("to"))
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	limit, err := intParam(q.Get("limit"), defaultPageSize)
	if err != nil || limit < 1 || limit > maxPageSize {
		writeError(w, http.StatusBadRequest, "limit must be between 1 and "+strconv.Itoa(maxPageSize))
		return
	}
	offset, err := intParam(q.Get("offset"), 0)
	if err != nil || offset < 0 {
		writeError(w, http.StatusBadRequest, "offset must be a non-negative integer")
		return
	}
	var personID *int
	if v := q.Get("person"); v != "" {
		id, err := strconv.Atoi(v)
		if err != nil {
			writeError(w, http.StatusBadRequest, "person must be an integer id")
			return
		}
		personID = &id
	}

	ctx := r.Context()

	var total int
	if err := s.db.QueryRow(ctx, `
		SELECT count(*) FROM people WHERE $1::int IS NULL OR id = $1`,
		personID,
	).Scan(&total); err != nil {
		serverError(w, err)
		return
	}

	rows, err := s.db.Query(ctx, `
		SELECT id, name, weekly_hours::float8
		FROM people
		WHERE $1::int IS NULL OR id = $1
		ORDER BY name, id
		LIMIT $2 OFFSET $3`,
		personID, limit, offset,
	)
	if err != nil {
		serverError(w, err)
		return
	}
	var people []personWeeks
	for rows.Next() {
		var p personWeeks
		if err := rows.Scan(&p.ID, &p.Name, &p.WeeklyHours); err != nil {
			rows.Close()
			serverError(w, err)
			return
		}
		people = append(people, p)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		serverError(w, err)
		return
	}

	ids := make([]int, len(people))
	for i, p := range people {
		ids[i] = p.ID
	}
	allocated, err := s.allocatedByWeek(r, ids, rng)
	if err != nil {
		serverError(w, err)
		return
	}

	weeks := rng.weeks()
	resp := capacityResponse{
		From:   rng.from.Format(dateLayout),
		To:     rng.to.Format(dateLayout),
		Weeks:  make([]string, len(weeks)),
		Total:  total,
		People: make([]personWeeks, len(people)),
	}
	for i, wk := range weeks {
		resp.Weeks[i] = wk.Format(dateLayout)
	}
	for i, p := range people {
		p.Weeks = make([]weekCell, len(weeks))
		for j, wk := range weeks {
			p.Weeks[j] = weekCell{
				Allocated: allocated[allocKey{p.ID, wk}],
				Capacity:  weeklyCapacity(p.WeeklyHours, wk),
			}
		}
		resp.People[i] = p
	}

	writeJSON(w, http.StatusOK, resp)
}

type allocKey struct {
	personID int
	week     time.Time
}

// allocatedByWeek spreads each assignment over its working days (Mon to Fri)
// inside the range and sums hours per person per week.
func (s *server) allocatedByWeek(r *http.Request, ids []int, rng dateRange) (map[allocKey]float64, error) {
	out := map[allocKey]float64{}
	if len(ids) == 0 {
		return out, nil
	}
	rows, err := s.db.Query(r.Context(), `
		SELECT a.person_id,
		       date_trunc('week', d)::date AS week,
		       sum(a.hours_per_day)::float8
		FROM assignments a
		CROSS JOIN LATERAL generate_series(
			greatest(a.start_date, $2::date),
			least(a.end_date, $3::date),
			interval '1 day'
		) AS d
		WHERE a.person_id = ANY($1)
		  AND a.start_date <= $3::date
		  AND a.end_date >= $2::date
		  AND extract(isodow FROM d) < 6
		GROUP BY 1, 2`,
		ids, rng.from, rng.to,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var k allocKey
		var hours float64
		if err := rows.Scan(&k.personID, &k.week, &hours); err != nil {
			return nil, err
		}
		out[k] = hours
	}
	return out, rows.Err()
}

func intParam(v string, def int) (int, error) {
	if v == "" {
		return def, nil
	}
	return strconv.Atoi(v)
}
