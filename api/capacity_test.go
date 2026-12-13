package main

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestCalendarWeeks(t *testing.T) {
	for _, tc := range []struct {
		from, to string
		days     []int
	}{
		{"2025-12-29", "2026-01-16", []int{5, 5, 5}},
		{"2025-12-31", "2026-01-02", []int{3}},
		{"2026-01-03", "2026-01-04", []int{0}},
		{"2026-01-04", "2026-01-05", []int{0, 1}},
	} {
		t.Run(tc.from+"_"+tc.to, func(t *testing.T) {
			from, _ := time.Parse(time.DateOnly, tc.from)
			to, _ := time.Parse(time.DateOnly, tc.to)
			weeks := calendarWeeks(from, to)
			if len(weeks) != len(tc.days) {
				t.Fatalf("got %d weeks, want %d", len(weeks), len(tc.days))
			}
			for i, w := range weeks {
				if w.WorkingDays != tc.days[i] {
					t.Errorf("week %s: got %d weekdays, want %d", w.Start, w.WorkingDays, tc.days[i])
				}
			}
		})
	}
}

func TestCapacityRejectsInvalidInput(t *testing.T) {
	s := &server{}
	for _, query := range []string{"", "from=no&to=2026-01-01", "from=2026-01-05&to=2026-01-01", "from=2025-01-01&to=2027-01-02", "from=0000-01-01&to=0000-01-02", "from=2026-01-01&to=2026-01-02&limit=101", "from=2026-01-01&to=2026-01-02&offset=-1"} {
		t.Run(query, func(t *testing.T) {
			w := httptest.NewRecorder()
			s.handleCapacity(w, httptest.NewRequest("GET", "/api/capacity?"+query, nil))
			if w.Code != 400 {
				t.Fatalf("status %d: %s", w.Code, w.Body.String())
			}
			var body map[string]string
			if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil || body["error"] == "" {
				t.Fatalf("expected JSON error, got %s", w.Body.String())
			}
		})
	}
}

func TestUpdateRejectsInvalidBody(t *testing.T) {
	s := &server{}
	for _, body := range []string{"", "null", "{}", `{"weekly_hours":null}`, `{"weekly_hours":-1}`, `{"weekly_hours":169}`, `{"weekly_hours":"40"}`, `{"weekly_hours":1e999}`, `{"weekly_hours":40,"name":"oops"}`, `{"weekly_hours":40} {}`, `[]`} {
		t.Run(body, func(t *testing.T) {
			r := httptest.NewRequest("PATCH", "/api/people/1", strings.NewReader(body))
			r.SetPathValue("id", "1")
			w := httptest.NewRecorder()
			s.handleUpdatePerson(w, r)
			if w.Code != 400 {
				t.Fatalf("status %d: %s", w.Code, w.Body.String())
			}
		})
	}
}
