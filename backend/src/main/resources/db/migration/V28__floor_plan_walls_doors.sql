-- =============================================================================
-- HMS Community | Flyway migration V28
-- US-26 (#339, PO kararı #235): kat planında odalardan bağımsız duvar ve kapı.
-- Gereksinimler: SRS 3.9, FR-26.9 ve DR-26.4.
--
-- facility_map_elements tablosuna iki öğe türü ve bir şekil eklenir (sütunlar ve var olan satırlar değişmez):
--   WALL, DOOR   duvar ve kapı. Bir servise, bölüme, odaya veya yatağa bağlanmaz; adı, kategorisi ve rengi yoktur.
--   LINE         iki nokta arasındaki düz çizgi; yalnızca duvar ve kapı kullanır. points tam iki noktadır:
--                [{"x": 4, "y": 6}, {"x": 12.5, "y": 6}]. Kapıda çizgi, kapı açıklığının iki ucudur.
--
-- Backend (#352'deki kat planı işlemleri) için:
--   * ElementType içine WALL ve DOOR, Shape içine LINE eklenir; OpenAPI şemaları da öyle.
--   * x, y, width, height çokgendeki gibi points'ten hesaplanır (MapGeometry.bounds, en az 1 birim).
--   * Noktaların kat ızgarasının içinde kalması, çokgende olduğu gibi serviste denetlenir (OutOfBounds).
--     Kapının bir duvarın üzerinde olması zorunlu değildir; yaklaştırma düzenleyicinin işidir.
--   * Bu migration backend değişikliğinden önce birleşebilir: duvar veya kapı kaydedilmedikçe hiçbir
--     satır değişmez. Backend, ElementType içinde WALL ve DOOR tanımlanmadan bu satırları okuyamaz.
--
-- Yetki değişmez: planı WARD_MANAGE düzenler (V22). Kat, oda veya harita satırı EKLENMEZ.
-- =============================================================================

SELECT set_config('hms.trusted_op', 'migration', false);

ALTER TABLE facility_map_elements
    DROP CONSTRAINT ck_map_elements_type,
    DROP CONSTRAINT ck_map_elements_shape,
    DROP CONSTRAINT ck_map_elements_points;

ALTER TABLE facility_map_elements
    ADD CONSTRAINT ck_map_elements_type  CHECK (element_type IN ('ZONE', 'ROOM', 'SPACE', 'BED', 'WALL', 'DOOR')),
    ADD CONSTRAINT ck_map_elements_shape CHECK (shape IN ('RECTANGLE', 'ELLIPSE', 'POLYGON', 'LINE')),
    -- Eksik alan NULL üretir ve NULL bir CHECK'i geçer; bu yüzden türler IS NOT DISTINCT FROM ile karşılaştırılır.
    ADD CONSTRAINT ck_map_elements_points CHECK (CASE shape
        WHEN 'POLYGON' THEN points IS NOT NULL AND jsonb_typeof(points) = 'array' AND jsonb_array_length(points) BETWEEN 3 AND 200
        WHEN 'LINE'    THEN points IS NOT NULL AND jsonb_typeof(points) = 'array' AND jsonb_array_length(points) = 2
            AND jsonb_typeof(points #> '{0,x}') IS NOT DISTINCT FROM 'number' AND points #> '{0,x}' >= '0'::jsonb
            AND jsonb_typeof(points #> '{0,y}') IS NOT DISTINCT FROM 'number' AND points #> '{0,y}' >= '0'::jsonb
            AND jsonb_typeof(points #> '{1,x}') IS NOT DISTINCT FROM 'number' AND points #> '{1,x}' >= '0'::jsonb
            AND jsonb_typeof(points #> '{1,y}') IS NOT DISTINCT FROM 'number' AND points #> '{1,y}' >= '0'::jsonb
            AND (points #> '{0,x}' <> points #> '{1,x}' OR points #> '{0,y}' <> points #> '{1,y}')
        ELSE points IS NULL END),
    ADD CONSTRAINT ck_map_elements_line CHECK ((shape = 'LINE') = (element_type IN ('WALL', 'DOOR'))
        AND (shape <> 'LINE' OR (label IS NULL AND color IS NULL)));

SELECT set_config('hms.trusted_op', '', false);
