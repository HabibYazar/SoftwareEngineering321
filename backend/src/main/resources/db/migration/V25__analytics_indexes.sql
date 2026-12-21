-- =============================================================================
-- HMS Community | Flyway migration V25
-- Gösterge paneli ve analiz sorguları için tarih indeksleri. Tablolar, kurallar ve veriler değişmez.
-- =============================================================================

CREATE INDEX idx_appointments_starts_at   ON appointments (starts_at);
CREATE INDEX idx_admissions_admitted_at   ON admissions (admitted_at);
CREATE INDEX idx_admissions_discharged_at ON admissions (discharged_at) WHERE discharged_at IS NOT NULL;
CREATE INDEX idx_physician_shifts_period  ON physician_shifts (starts_at, ends_at);
CREATE INDEX idx_patients_created_at      ON patients (created_at);
CREATE INDEX idx_lab_requests_created_at  ON lab_requests (created_at);
