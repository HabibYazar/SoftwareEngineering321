-- HMS Community V15: optional US-22 ward occupancy read model.
-- This is NOT US-23 (admissions, transfers, discharges). No person/clinical data.
-- Schema changes contain no demo data. Local-only synthetic examples live in db/seed.
SELECT set_config('hms.trusted_op', 'migration', false);

INSERT INTO permissions (id, code, module, story, description_tr, description_en) VALUES
(21, 'WARD_OCCUPANCY_VIEW', 'inpatient', 'US-22',
 'Servis ve yatak doluluğunu görüntüleme', 'View wards and bed occupancy');
-- Administrator automatically receives new permissions under the V1 policy.
-- No permission is granted to other roles without explicit product-owner approval.

CREATE TABLE hospital_wards (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL UNIQUE CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
    is_active boolean NOT NULL DEFAULT true
);

CREATE TABLE hospital_beds (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    ward_id uuid NOT NULL REFERENCES hospital_wards(id) ON DELETE RESTRICT,
    label text NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 40),
    occupied boolean NOT NULL DEFAULT false,
    CONSTRAINT uq_hospital_bed_label UNIQUE (ward_id, label)
);
CREATE INDEX idx_hospital_beds_ward ON hospital_beds (ward_id);

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hms_app') THEN
        GRANT SELECT ON hospital_wards, hospital_beds TO hms_app;
    END IF;
END
$$;

SELECT set_config('hms.trusted_op', '', false);
