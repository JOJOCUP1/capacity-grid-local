package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// TEST_DATABASE_URL enables real PostgreSQL checks. A temporary schema isolates
// these fixtures and updates from the running app and fixed assignment seed.
func testDatabase(t *testing.T) *server {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set TEST_DATABASE_URL to run PostgreSQL integration checks")
	}
	ctx := context.Background()
	admin, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	schema := fmt.Sprintf("capacity_test_%d", time.Now().UnixNano())
	if _, err = admin.Exec(ctx, "CREATE SCHEMA "+schema); err != nil {
		admin.Close()
		t.Fatal(err)
	}
	t.Cleanup(func() { admin.Exec(ctx, "DROP SCHEMA "+schema+" CASCADE"); admin.Close() })
	config, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	config.ConnConfig.RuntimeParams["search_path"] = schema
	db, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(db.Close)
	ddl, err := os.ReadFile("../db/schema.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(ctx, string(ddl)); err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(ctx, `INSERT INTO people(id,name,weekly_hours) VALUES (1,'Ana',40),(2,'Zero',0),(3,'Unassigned',20);
 INSERT INTO projects(id,name) VALUES (1,'Atlas');
 INSERT INTO assignments(person_id,project_id,start_date,end_date,hours_per_day) VALUES
 (1,1,'2025-12-29','2026-01-04',4),
 (1,1,'2025-12-29','2026-01-04',4),
 (1,1,'2026-01-02','2026-01-05',0.1),
 (2,1,'2026-01-03','2026-01-05',4);`)
	if err != nil {
		t.Fatal(err)
	}
	return &server{db: db}
}

func getCapacity(t *testing.T, s *server, query string) capacityResponse {
	t.Helper()
	w := httptest.NewRecorder()
	s.handleCapacity(w, httptest.NewRequest("GET", "/api/capacity?"+query, nil))
	if w.Code != 200 {
		t.Fatalf("status %d: %s", w.Code, w.Body.String())
	}
	var result capacityResponse
	if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	return result
}

func TestPostgresCapacityAndEdit(t *testing.T) {
	s := testDatabase(t)
	result := getCapacity(t, s, "from=2025-12-29&to=2026-01-11")
	if result.Total != 3 || len(result.People) != 3 {
		t.Fatalf("unexpected roster: %+v", result)
	}
	ana := result.People[0]
	if ana.Weeks[0].AllocatedHours != 40.1 || !ana.Weeks[0].OverAllocated || ana.Weeks[1].AllocatedHours != 0.1 {
		t.Fatalf("duplicates, decimals or weekend exclusion wrong: %+v", ana)
	}
	if !result.People[1].Weeks[1].OverAllocated || result.People[2].Weeks[0].AllocatedHours != 0 {
		t.Fatal("zero capacity and unassigned people must be retained")
	}
	partial := getCapacity(t, s, "from=2025-12-31&to=2026-01-02")
	if partial.People[0].Weeks[0].AllocatedHours != 24.1 || partial.People[0].Weeks[0].CapacityHours != 24 {
		t.Fatalf("partial range wrong: %+v", partial)
	}
	weekend := getCapacity(t, s, "from=2026-01-03&to=2026-01-04")
	for _, p := range weekend.People {
		if p.Weeks[0].AllocatedHours != 0 || p.Weeks[0].CapacityHours != 0 || p.Weeks[0].OverAllocated {
			t.Fatalf("weekend must be zero: %+v", p)
		}
	}
	page := getCapacity(t, s, "from=2026-01-01&to=2026-01-02&limit=1&offset=1")
	if page.Total != 3 || len(page.People) != 1 || page.People[0].ID != 2 {
		t.Fatalf("pagination wrong: %+v", page)
	}
	empty := getCapacity(t, s, "from=2026-01-01&to=2026-01-02&offset=100")
	if empty.Total != 3 || len(empty.People) != 0 || len(empty.Weeks) != 1 {
		t.Fatalf("empty page wrong: %+v", empty)
	}
	search := getCapacity(t, s, "from=2026-01-01&to=2026-01-02&q=ANA")
	if search.Total != 1 || search.People[0].ID != 1 {
		t.Fatalf("search wrong: %+v", search)
	}
	missing := getCapacity(t, s, "from=2026-01-01&to=2026-01-02&q=missing")
	if missing.Total != 0 || len(missing.People) != 0 {
		t.Fatalf("empty search wrong: %+v", missing)
	}
	r := httptest.NewRequest("PATCH", "/api/people/1", strings.NewReader(`{"weekly_hours":50.5}`))
	r.SetPathValue("id", "1")
	w := httptest.NewRecorder()
	s.handleUpdatePerson(w, r)
	if w.Code != 200 {
		t.Fatalf("update failed: %s", w.Body.String())
	}
	updated := getCapacity(t, s, "from=2025-12-29&to=2026-01-11")
	if updated.People[0].WeeklyHours != 50.5 || updated.People[0].Weeks[0].CapacityHours != 50.5 || updated.People[0].Weeks[0].OverAllocated {
		t.Fatalf("edit did not update dependent capacity: %+v", updated.People[0])
	}
	r = httptest.NewRequest("PATCH", "/api/people/99", strings.NewReader(`{"weekly_hours":0}`))
	r.SetPathValue("id", "99")
	w = httptest.NewRecorder()
	s.handleUpdatePerson(w, r)
	if w.Code != 404 {
		t.Fatalf("missing person: status %d", w.Code)
	}
}
