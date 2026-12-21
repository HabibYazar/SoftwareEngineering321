-- =============================================================================
-- HMS Community | Flyway migration V24
-- US-04 genişletmesi: denetim kayıtlarında rol, modül, kayıt türü, sonuç ve anahtar sözcükle arama, sıralama,
-- tek olayın ayrıntısı ve dışa aktarma.
--
-- audit_search (V2) aynen kalır. Yeni fonksiyon da SECURITY DEFINER'dır: AUDIT_LOG_VIEW iznini kendisi denetler
-- ve her okumayı loglar (görüntüleme AUDIT_LOG_VIEWED, dışa aktarma AUDIT_LOG_EXPORTED). Uygulama rolünün
-- audit_log üzerinde hâlâ hiçbir yetkisi yoktur; kayıtları değiştiren veya silen bir yol eklenmez.
-- Anahtar sözcük yalnızca kullanıcı, eylem, modül, kayıt türü ve kimliğinde aranır; details içinde aranmaz.
-- =============================================================================

SELECT set_config('hms.trusted_op', 'migration', false);

INSERT INTO audit_actions (id, code, category, description_tr, description_en) VALUES
(55, 'AUDIT_LOG_EXPORTED', 'AUDIT', 'Log kayıtlarının dosyaya aktarılması', 'Audit log exported to a file');

CREATE FUNCTION audit_event_search(p_purpose       text,
                                   p_ids           bigint[]    DEFAULT NULL,
                                   p_actor_user_id uuid        DEFAULT NULL,
                                   p_actor_role    text        DEFAULT NULL,
                                   p_action        text        DEFAULT NULL,
                                   p_category      text        DEFAULT NULL,
                                   p_entity_type   text        DEFAULT NULL,
                                   p_result        text        DEFAULT NULL,
                                   p_from          timestamptz DEFAULT NULL,
                                   p_to            timestamptz DEFAULT NULL,
                                   p_keyword       text        DEFAULT NULL,
                                   p_sort          text        DEFAULT 'occurredAt',
                                   p_descending    boolean     DEFAULT true,
                                   p_limit         integer     DEFAULT 20,
                                   p_offset        integer     DEFAULT 0)
    RETURNS TABLE (id bigint, occurred_at timestamptz, actor_username text, actor_role text, action text,
                   action_description text, action_category text, result text, entity_type text, entity_id uuid,
                   details jsonb, source text, total_count bigint)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
    v_actor   uuid := hms_require_permission('AUDIT_LOG_VIEW');
    v_keyword text := lower(nullif(btrim(p_keyword), ''));
    v_result  smallint := CASE p_result WHEN 'SUCCESS' THEN 1 WHEN 'FAILURE' THEN 2 WHEN 'DENIED' THEN 3 END;
BEGIN
    IF p_purpose IS NULL OR p_purpose NOT IN ('LIST', 'DETAIL', 'EXPORT') THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'p_purpose must be LIST, DETAIL or EXPORT';
    END IF;
    IF p_limit IS NULL OR p_limit < 1 OR p_limit > (CASE p_purpose WHEN 'EXPORT' THEN 50001 ELSE 500 END)
       OR p_offset IS NULL OR p_offset < 0 THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'p_limit or p_offset is out of range';
    END IF;
    IF p_sort IS NULL OR p_sort NOT IN ('occurredAt', 'actor', 'actorRole', 'action', 'category', 'entityType', 'result') THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'p_sort is not a sortable column';
    END IF;
    IF p_result IS NOT NULL AND v_result IS NULL THEN
        RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'p_result must be SUCCESS, FAILURE or DENIED';
    END IF;

    PERFORM audit_write(v_actor, CASE p_purpose WHEN 'EXPORT' THEN 'AUDIT_LOG_EXPORTED' ELSE 'AUDIT_LOG_VIEWED' END,
                        'AUDIT_LOG', NULL,
                        jsonb_strip_nulls(jsonb_build_object(
                            'purpose', p_purpose, 'selected', cardinality(p_ids),
                            'eventId', CASE WHEN p_purpose = 'DETAIL' THEN p_ids[1] END,
                            'actorUserId', p_actor_user_id, 'actorRole', p_actor_role, 'action', p_action,
                            'category', p_category, 'entityType', p_entity_type, 'result', p_result,
                            'from', p_from, 'to', p_to, 'keyword', CASE WHEN v_keyword IS NOT NULL THEN true END,
                            'limit', p_limit, 'offset', p_offset)),
                        'SUCCESS', hms_session_id());

    RETURN QUERY
    WITH matched AS (
        SELECT l.id, l.occurred_at, a.username AS actor_username, r.code AS actor_role, act.code AS action,
               act.description_en AS action_description, act.category AS action_category,
               CASE l.result WHEN 1 THEN 'SUCCESS' WHEN 2 THEN 'FAILURE' ELSE 'DENIED' END AS result,
               et.code AS entity_type, l.entity_id, l.details, 'LIVE'::text AS source
        FROM audit_log l
        JOIN audit_actions act           ON act.id = l.action_id
        LEFT JOIN user_accounts a        ON a.id = l.actor_user_id
        LEFT JOIN roles r                ON r.id = l.actor_role_id
        LEFT JOIN audit_entity_types et  ON et.id = l.entity_type_id
        WHERE (p_ids           IS NULL OR l.id = ANY (p_ids))
          AND (p_actor_user_id IS NULL OR l.actor_user_id = p_actor_user_id)
          AND (p_actor_role    IS NULL OR r.code = p_actor_role)
          AND (p_action        IS NULL OR act.code = p_action)
          AND (p_category      IS NULL OR act.category = p_category)
          AND (p_entity_type   IS NULL OR et.code = p_entity_type)
          AND (v_result        IS NULL OR l.result = v_result)
          AND (p_from          IS NULL OR l.occurred_at >= p_from)
          AND (p_to            IS NULL OR l.occurred_at <  p_to)
        UNION ALL
        SELECT x.id, x.occurred_at, x.actor_username, x.actor_role, x.action,
               act.description_en, x.action_category, x.result, x.entity_type, x.entity_id, x.details, 'ARCHIVE'::text
        FROM audit_log_restored x
        LEFT JOIN audit_actions act ON act.code = x.action
        WHERE (p_ids           IS NULL OR x.id = ANY (p_ids))
          AND (p_actor_user_id IS NULL OR x.actor_user_id = p_actor_user_id)
          AND (p_actor_role    IS NULL OR x.actor_role = p_actor_role)
          AND (p_action        IS NULL OR x.action = p_action)
          AND (p_category      IS NULL OR x.action_category = p_category)
          AND (p_entity_type   IS NULL OR x.entity_type = p_entity_type)
          AND (p_result        IS NULL OR x.result = p_result)
          AND (p_from          IS NULL OR x.occurred_at >= p_from)
          AND (p_to            IS NULL OR x.occurred_at <  p_to)
    ), filtered AS (
        SELECT m.*
        FROM matched m
        WHERE v_keyword IS NULL
           OR position(v_keyword IN lower(concat_ws(' ', m.actor_username, m.actor_role, m.action, replace(m.action, '_', ' '),
                                                    m.action_description, m.action_category, m.entity_type,
                                                    replace(m.entity_type, '_', ' '), m.entity_id::text, m.id::text))) > 0
    )
    SELECT f.id, f.occurred_at, f.actor_username, f.actor_role, f.action, f.action_description, f.action_category,
           f.result, f.entity_type, f.entity_id, f.details, f.source, count(*) OVER ()
    FROM filtered f
    ORDER BY CASE WHEN p_sort = 'occurredAt' AND NOT p_descending THEN f.occurred_at END ASC,
             CASE WHEN p_sort = 'occurredAt' AND p_descending     THEN f.occurred_at END DESC,
             CASE WHEN p_sort <> 'occurredAt' AND NOT p_descending THEN
                 CASE p_sort WHEN 'actor' THEN f.actor_username WHEN 'actorRole' THEN f.actor_role WHEN 'action' THEN f.action
                             WHEN 'category' THEN f.action_category WHEN 'entityType' THEN f.entity_type ELSE f.result END
             END ASC NULLS LAST,
             CASE WHEN p_sort <> 'occurredAt' AND p_descending THEN
                 CASE p_sort WHEN 'actor' THEN f.actor_username WHEN 'actorRole' THEN f.actor_role WHEN 'action' THEN f.action
                             WHEN 'category' THEN f.action_category WHEN 'entityType' THEN f.entity_type ELSE f.result END
             END DESC NULLS LAST,
             f.occurred_at DESC, f.id DESC
    LIMIT p_limit OFFSET p_offset;
END
$$;

REVOKE EXECUTE ON FUNCTION audit_event_search(text, bigint[], uuid, text, text, text, text, text, timestamptz,
    timestamptz, text, text, boolean, integer, integer) FROM PUBLIC;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hms_app') THEN
        GRANT EXECUTE ON FUNCTION audit_event_search(text, bigint[], uuid, text, text, text, text, text, timestamptz,
            timestamptz, text, text, boolean, integer, integer) TO hms_app;
        GRANT SELECT ON audit_entity_types TO hms_app;
    END IF;
END
$$;

SELECT set_config('hms.trusted_op', '', false);
