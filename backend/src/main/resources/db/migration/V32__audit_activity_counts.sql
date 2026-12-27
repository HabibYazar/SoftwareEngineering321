-- =============================================================================
-- HMS Community | Flyway migration V32
-- US-04 (#152): denetim ekranındaki "son 24 saat" grafiği için saat ve sonuca göre olay sayıları.
--
-- Grafik daha önce sayıları bulmak için bütün olayları audit_event_search (V24) ile 500'lük sayfalarla okuyordu;
-- her sayfa ayrı bir AUDIT_LOG_VIEWED olayı yazdığından ekranı bir kez açmak otuzdan fazla kayıt üretiyordu.
-- Bu fonksiyon aynı sayıları tek okumada verir. Denetim azalmaz: AUDIT_LOG_VIEW iznini kendisi denetler ve okumayı
-- audit_event_search gibi AUDIT_LOG_VIEWED olarak (purpose = ACTIVITY, okunan aralıkla) loglar.
--
-- Yalnızca yeni bir fonksiyon eklenir; tablo, veri, izin ve mevcut fonksiyonlar değişmez. Uygulama rolünün audit_log
-- üzerinde hâlâ hiçbir yetkisi yoktur. Sonuç yalnızca sayıdır; kullanıcı, kayıt kimliği veya ayrıntı döndürmez.
-- =============================================================================

CREATE FUNCTION audit_activity_counts(p_from timestamptz, p_to timestamptz)
    RETURNS TABLE (hour timestamptz, result text, total bigint)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
    v_actor uuid := hms_require_permission('AUDIT_LOG_VIEW');
BEGIN
    IF p_from IS NULL OR p_to IS NULL OR p_from >= p_to OR p_to - p_from > interval '31 days' THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'p_from and p_to must span at most 31 days';
    END IF;

    PERFORM audit_write(v_actor, 'AUDIT_LOG_VIEWED', 'AUDIT_LOG', NULL,
                        jsonb_build_object('purpose', 'ACTIVITY', 'from', p_from, 'to', p_to),
                        'SUCCESS', hms_session_id());

    RETURN QUERY
    SELECT date_trunc('hour', e.occurred_at, 'UTC'), e.result, count(*)
    FROM (
        SELECT l.occurred_at, CASE l.result WHEN 1 THEN 'SUCCESS' WHEN 2 THEN 'FAILURE' ELSE 'DENIED' END AS result
        FROM audit_log l
        WHERE l.occurred_at >= p_from AND l.occurred_at < p_to
        UNION ALL
        SELECT x.occurred_at, x.result
        FROM audit_log_restored x
        WHERE x.occurred_at >= p_from AND x.occurred_at < p_to
    ) e
    GROUP BY 1, 2
    ORDER BY 1, 2;
END
$$;

REVOKE EXECUTE ON FUNCTION audit_activity_counts(timestamptz, timestamptz) FROM PUBLIC;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hms_app') THEN
        GRANT EXECUTE ON FUNCTION audit_activity_counts(timestamptz, timestamptz) TO hms_app;
    END IF;
END
$$;
