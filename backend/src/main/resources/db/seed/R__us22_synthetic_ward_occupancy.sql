-- Local Docker demo only: clearly synthetic wards and bed occupancy.
-- No patient identities, admissions or real hospital counts. Safe to rerun:
-- existing ward/bed state is not overwritten by later Flyway runs.
SELECT set_config('hms.trusted_op', 'migration', true);

INSERT INTO hospital_wards (id, name) VALUES
('5e0d0000-0000-4000-8000-000000000301', 'Demo Kuzey Servisi'),
('5e0d0000-0000-4000-8000-000000000302', 'Demo Güney Servisi')
ON CONFLICT DO NOTHING;

INSERT INTO hospital_beds (id, ward_id, label, occupied) VALUES
('5e0d0000-0000-4000-8000-000000000311', '5e0d0000-0000-4000-8000-000000000301', 'K-01', true),
('5e0d0000-0000-4000-8000-000000000312', '5e0d0000-0000-4000-8000-000000000301', 'K-02', false),
('5e0d0000-0000-4000-8000-000000000313', '5e0d0000-0000-4000-8000-000000000301', 'K-03', false),
('5e0d0000-0000-4000-8000-000000000321', '5e0d0000-0000-4000-8000-000000000302', 'G-01', true),
('5e0d0000-0000-4000-8000-000000000322', '5e0d0000-0000-4000-8000-000000000302', 'G-02', false)
ON CONFLICT DO NOTHING;

SELECT set_config('hms.trusted_op', '', true);
