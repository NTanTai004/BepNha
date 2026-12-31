-- Bếp Nhà v1.5 — private AI conversation archive (logical deletion).
-- Apply after 12_v15_spaces.sql. Safe to re-run. No historical rows erased.
BEGIN;
SET LOCAL search_path TO bep_nha,pg_catalog;
DO $$ BEGIN
  IF bep_nha.schema_version_v15()<>15 THEN RAISE EXCEPTION 'Apply 12_v15_spaces.sql first'; END IF;
END $$;

-- The trusted backend supplies the actor derived from a verified JWT, not
-- from request data. Even an owner of the household cannot archive another
-- member's private conversation. Viewers may manage their own AI history.
CREATE OR REPLACE FUNCTION bep_nha.archive_ai_conversation(p_space uuid,p_actor uuid,p_conversation uuid,p_confirm boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE v_archived_at timestamptz;
BEGIN
    IF p_confirm IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'AI_ARCHIVE_CONFIRM_REQUIRED' USING ERRCODE='22023';
    END IF;
    SELECT c.archived_at INTO v_archived_at FROM ai_conversations c
      WHERE c.id=p_conversation AND c.space_id=p_space AND c.user_id=p_actor FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'AI_CONVERSATION_NOT_FOUND' USING ERRCODE='42501'; END IF;
    PERFORM require_member(p_space,p_actor,false);
    -- Retries after a lost reply must succeed without changing the timestamp.
    -- Serialize with append_ai_message's row lock; once archive commits an
    -- in-flight provider result cannot append to or recreate this history.
    IF v_archived_at IS NULL THEN
        UPDATE ai_conversations SET archived_at=clock_timestamp() WHERE id=p_conversation;
    END IF;
    RETURN p_conversation;
END $$;

-- Both API reads and the restricted SQL routine exclude archived history.
-- A second active-conversation predicate protects the message projection
-- if archive commits while this function was checking membership.
CREATE OR REPLACE FUNCTION bep_nha.read_ai_messages(p_conversation uuid,p_actor uuid,p_limit integer DEFAULT 100)
RETURNS TABLE(id uuid,role text,content text,structured_result jsonb,created_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE v_space uuid;
BEGIN
    SELECT c.space_id INTO v_space FROM ai_conversations c
      WHERE c.id=p_conversation AND c.user_id=p_actor AND c.archived_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'AI_CONVERSATION_NOT_FOUND' USING ERRCODE='42501'; END IF;
    PERFORM require_member(v_space,p_actor,false);
    IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'INVALID_LIMIT'; END IF;
    RETURN QUERY SELECT m.id,m.role,m.content,m.structured_result,m.created_at FROM ai_messages m
      JOIN ai_conversations c ON (c.id,c.space_id,c.user_id)=(m.conversation_id,m.space_id,m.user_id)
      WHERE c.id=p_conversation AND c.user_id=p_actor AND c.archived_at IS NULL
      ORDER BY m.created_at DESC,m.id DESC LIMIT p_limit;
END $$;

REVOKE ALL ON FUNCTION bep_nha.archive_ai_conversation(uuid,uuid,uuid,boolean),
  bep_nha.read_ai_messages(uuid,uuid,integer) FROM PUBLIC,anon,authenticated,service_role,bep_nha_worker;
GRANT EXECUTE ON FUNCTION bep_nha.archive_ai_conversation(uuid,uuid,uuid,boolean),
  bep_nha.read_ai_messages(uuid,uuid,integer) TO bep_nha_backend;
COMMIT;
