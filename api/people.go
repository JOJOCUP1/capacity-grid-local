package main

import (
	"encoding/json"
	"errors"
	"github.com/jackc/pgx/v5"
	"io"
	"log"
	"math"
	"net/http"
	"strconv"
)

// Weekly hours are the person's global work schedule, not a dated exception.
func (s *server) handleUpdatePerson(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 32)
	if err != nil || id < 1 {
		jsonError(w, 400, "Person ID must be a positive integer")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 1024)
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	var input struct {
		WeeklyHours *float64 `json:"weekly_hours"`
	}
	if err = decoder.Decode(&input); err != nil {
		jsonError(w, 400, "Provide a JSON object with weekly_hours")
		return
	}
	var extra any
	if err = decoder.Decode(&extra); err != io.EOF {
		jsonError(w, 400, "Provide a single JSON object")
		return
	}
	if input.WeeklyHours == nil || math.IsNaN(*input.WeeklyHours) || math.IsInf(*input.WeeklyHours, 0) || *input.WeeklyHours < 0 || *input.WeeklyHours > 168 {
		jsonError(w, 400, "weekly_hours must be a number between 0 and 168")
		return
	}
	var result person
	// Pass the shortest decimal representation as text, preserving the decimal
	// value in PostgreSQL NUMERIC instead of casting a binary float in SQL.
	hours := strconv.FormatFloat(*input.WeeklyHours, 'f', -1, 64)
	err = s.db.QueryRow(r.Context(), `UPDATE people SET weekly_hours=$2::text::numeric WHERE id=$1 RETURNING id,name,weekly_hours::float8`, id, hours).Scan(&result.ID, &result.Name, &result.WeeklyHours)
	if errors.Is(err, pgx.ErrNoRows) {
		jsonError(w, 404, "Person not found")
		return
	}
	if err != nil {
		log.Printf("update person: %v", err)
		jsonError(w, 500, "Could not save weekly hours")
		return
	}
	writeJSON(w, 200, result)
}
