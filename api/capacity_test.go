package main

import "testing"

func TestParseRangeSnapsToWholeWeeks(t *testing.T) {
	cases := []struct {
		from, to         string
		wantFrom, wantTo string
		weeks            int
	}{
		{"2025-12-29", "2026-01-16", "2025-12-29", "2026-01-18", 3},
		{"2026-01-07", "2026-01-07", "2026-01-05", "2026-01-11", 1},
		{"2026-01-04", "2026-01-05", "2025-12-29", "2026-01-11", 2},
		{"2025-01-01", "2026-12-31", "2024-12-30", "2027-01-03", 105},
	}
	for _, c := range cases {
		r, err := parseRange(c.from, c.to)
		if err != nil {
			t.Fatalf("%s..%s: %v", c.from, c.to, err)
		}
		if got := r.from.Format(dateLayout); got != c.wantFrom {
			t.Errorf("%s..%s: from = %s, want %s", c.from, c.to, got, c.wantFrom)
		}
		if got := r.to.Format(dateLayout); got != c.wantTo {
			t.Errorf("%s..%s: to = %s, want %s", c.from, c.to, got, c.wantTo)
		}
		if got := len(r.weeks()); got != c.weeks {
			t.Errorf("%s..%s: %d weeks, want %d", c.from, c.to, got, c.weeks)
		}
	}
}

func TestParseRangeRejectsBadInput(t *testing.T) {
	bad := [][2]string{
		{"", "2026-01-01"},
		{"2026-01-10", "2026-01-01"},
		{"2026/01/01", "2026-01-02"},
		{"2024-01-01", "2026-06-01"},
	}
	for _, b := range bad {
		if _, err := parseRange(b[0], b[1]); err == nil {
			t.Errorf("%s..%s: expected an error", b[0], b[1])
		}
	}
}
