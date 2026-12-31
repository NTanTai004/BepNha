-- Bếp Nhà v1.5 recovery: sender-only confirmed group-message recall.
-- Additive, idempotent migration; apply after 12_v15_spaces.sql.
-- Recall retains ID/sent_at for FK cursors and tombstones, hides all payload
-- from service APIs. Private attachment blobs are NOT exposed or deleted here.
BEGIN;
SET LOCAL search_path TO bep_nha,pg_catalog;
DO $$ BEGIN
  IF bep_nha.schema_version_v15()<>15 THEN RAISE EXCEPTION 'Apply 12_v15_spaces.sql first'; END IF;
END $$;
ALTER TABLE bep_nha.chat_messages ADD COLUMN IF NOT EXISTS recalled_at timestamptz;
CREATE INDEX IF NOT EXISTS ix_chat_recalled_room_sent_v15 ON bep_nha.chat_messages(room_id,sent_at,id)
  WHERE recalled_at IS NOT NULL;

CREATE OR REPLACE FUNCTION bep_nha.recall_chat_message(p_room uuid,p_actor uuid,p_message uuid,p_confirm boolean)
RETURNS timestamptz LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE v_space uuid; v_joined timestamptz; v_recalled timestamptz;
BEGIN
    IF p_confirm IS DISTINCT FROM true THEN RAISE EXCEPTION 'CHAT_RECALL_CONFIRM_REQUIRED' USING ERRCODE='22023'; END IF;
    SELECT space_id INTO v_space FROM chat_rooms WHERE id=p_room;
    IF NOT FOUND THEN RAISE EXCEPTION 'CHAT_ACCESS_DENIED' USING ERRCODE='42501'; END IF;
    PERFORM lock_space(v_space,p_actor,true);
    v_joined:=chat_joined_at(p_room,p_actor,true);
    SELECT m.recalled_at INTO v_recalled FROM chat_messages m
      WHERE m.room_id=p_room AND m.id=p_message AND m.sender_id=p_actor AND m.sent_at>=v_joined
      FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'CHAT_RECALL_DENIED' USING ERRCODE='42501'; END IF;
    -- Retry is harmless; sender, timestamp, reply and cursor references remain.
    IF v_recalled IS NOT NULL THEN RETURN v_recalled; END IF;
    v_recalled:=clock_timestamp();
    UPDATE chat_messages SET recalled_at=v_recalled,body=NULL WHERE id=p_message AND room_id=p_room;
    DELETE FROM chat_reactions WHERE room_id=p_room AND message_id=p_message;
    DELETE FROM chat_pins WHERE room_id=p_room AND message_id=p_message;
    DELETE FROM chat_shares WHERE room_id=p_room AND message_id=p_message;
    -- Keep attachment metadata for operator retention/cleanup, but deny reads.
    RETURN v_recalled;
END $$;

-- All existing content-specific routines (including share, attachment, reply,
-- pin, reactions and read_notifications) use this gate.
CREATE OR REPLACE FUNCTION bep_nha.can_read_chat_message(p_room uuid,p_actor uuid,p_message uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
 SELECT EXISTS(
    SELECT 1 FROM chat_messages m JOIN space_members sm ON sm.space_id=m.space_id AND sm.user_id=p_actor
    JOIN app_users u ON u.id=sm.user_id JOIN spaces s ON s.id=sm.space_id
    WHERE m.room_id=p_room AND m.id=p_message AND m.recalled_at IS NULL AND sm.status='active' AND m.sent_at>=sm.joined_at
       AND u.disabled_at IS NULL AND s.archived_at IS NULL
 )
$$;

CREATE OR REPLACE FUNCTION bep_nha.read_chat_messages(p_room uuid,p_actor uuid,p_before_time timestamptz DEFAULT NULL,
   p_before_id uuid DEFAULT NULL,p_limit integer DEFAULT 50)
RETURNS TABLE(id uuid,sender_id uuid,sender_name text,body text,reply_to_id uuid,sent_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE v_joined timestamptz;
BEGIN
    v_joined:=chat_joined_at(p_room,p_actor,false);
    IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 OR (p_before_time IS NULL)<>(p_before_id IS NULL) THEN RAISE EXCEPTION 'INVALID_CURSOR'; END IF;
    RETURN QUERY SELECT m.id,m.sender_id,u.display_name,m.body,
         CASE WHEN reply.sent_at>=v_joined AND reply.recalled_at IS NULL THEN m.reply_to_id ELSE NULL END,
         m.sent_at
      FROM chat_messages m JOIN app_users u ON u.id=m.sender_id
      LEFT JOIN chat_messages reply ON reply.room_id=m.room_id AND reply.id=m.reply_to_id
      WHERE m.room_id=p_room AND m.sent_at>=v_joined AND m.recalled_at IS NULL AND
          (p_before_time IS NULL OR (m.sent_at,m.id)<(p_before_time,p_before_id))
      ORDER BY m.sent_at DESC,m.id DESC LIMIT p_limit;
END $$;

CREATE OR REPLACE FUNCTION bep_nha.read_chat_pins(p_room uuid,p_actor uuid)
RETURNS TABLE(message_id uuid,pinned_by uuid,pinned_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE v_joined timestamptz;
BEGIN
    v_joined:=chat_joined_at(p_room,p_actor,false);
    RETURN QUERY SELECT cp.message_id,cp.pinned_by,cp.pinned_at
      FROM chat_pins cp JOIN chat_messages m ON m.room_id=cp.room_id AND m.id=cp.message_id
      WHERE cp.room_id=p_room AND m.sent_at>=v_joined AND m.recalled_at IS NULL ORDER BY cp.pinned_at DESC;
END $$;

CREATE OR REPLACE FUNCTION bep_nha.mark_chat_read(p_room uuid,p_actor uuid,p_message uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE v_joined timestamptz;
BEGIN
    v_joined:=chat_joined_at(p_room,p_actor,false);
    -- A visible tombstone can advance the read cursor; this doesn't grant
    -- access to recalled content or any history predating joined_at.
    IF NOT EXISTS(SELECT 1 FROM chat_messages m WHERE m.room_id=p_room AND
           m.id=p_message AND m.sent_at>=v_joined) THEN RAISE EXCEPTION 'CHAT_TARGET_NOT_VISIBLE' USING ERRCODE='42501'; END IF;
    -- Monotone lexicographic (time,id) cursor, never moves backward.
    UPDATE chat_members cm SET last_read_message_id=p_message
      WHERE cm.room_id=p_room AND cm.user_id=p_actor AND
      (cm.last_read_message_id IS NULL OR EXISTS(
        SELECT 1 FROM chat_messages old JOIN chat_messages newer ON newer.id=p_message AND newer.room_id=p_room
          WHERE old.id=cm.last_read_message_id AND old.room_id=p_room AND (old.sent_at,old.id)<(newer.sent_at,newer.id)
      ));
END $$;

CREATE OR REPLACE FUNCTION bep_nha.chat_unread_count(p_room uuid,p_actor uuid)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE v_joined timestamptz; v_count bigint;
BEGIN
    v_joined:=chat_joined_at(p_room,p_actor,false);
    SELECT count(*) INTO v_count FROM chat_messages m
    LEFT JOIN chat_members cm ON cm.room_id=m.room_id AND cm.user_id=p_actor
    LEFT JOIN chat_messages old ON old.room_id=cm.room_id AND old.id=cm.last_read_message_id
    WHERE m.room_id=p_room AND m.recalled_at IS NULL AND m.sent_at>=v_joined AND m.sender_id<>p_actor
       AND (old.id IS NULL OR (m.sent_at,m.id)>(old.sent_at,old.id));
    RETURN v_count;
END $$;

CREATE OR REPLACE FUNCTION bep_nha.eligible_chat_recipients(p_room uuid,p_message uuid)
RETURNS TABLE(user_id uuid,in_app_enabled boolean,push_allowed boolean)
LANGUAGE sql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
 SELECT sm.user_id,coalesce(np.in_app_enabled,true),
        push_is_enabled(sm.user_id,'chat') AND NOT (
          coalesce(cm.muted,false) AND (cm.muted_until IS NULL OR cm.muted_until>statement_timestamp())
        )
 FROM chat_messages m JOIN space_members sm ON sm.space_id=m.space_id
 JOIN spaces s ON s.id=sm.space_id AND s.archived_at IS NULL
 JOIN app_users u ON u.id=sm.user_id AND u.disabled_at IS NULL
 LEFT JOIN chat_members cm ON cm.room_id=m.room_id AND cm.user_id=sm.user_id
 LEFT JOIN notification_preferences np ON np.user_id=sm.user_id AND np.kind='chat'
 WHERE m.room_id=p_room AND m.id=p_message AND m.recalled_at IS NULL AND sm.status='active' AND m.sent_at>=sm.joined_at AND sm.user_id<>m.sender_id
$$;

-- New client reads tombstones and visible payload in one SQL statement.
-- Legacy callers keep their existing return signature and skip recalled rows.
CREATE OR REPLACE FUNCTION bep_nha.read_chat_messages_v15(p_room uuid,p_actor uuid,p_before_time timestamptz DEFAULT NULL,
   p_before_id uuid DEFAULT NULL,p_limit integer DEFAULT 50)
RETURNS TABLE(id uuid,sender_id uuid,sender_name text,body text,reply_to_id uuid,sent_at timestamptz,
    recalled_at timestamptz,reply_to_recalled boolean,reactions jsonb,attachments jsonb,shares jsonb)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE v_joined timestamptz;
BEGIN
    v_joined:=chat_joined_at(p_room,p_actor,false);
    IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 OR (p_before_time IS NULL)<>(p_before_id IS NULL) THEN RAISE EXCEPTION 'INVALID_CURSOR'; END IF;
    RETURN QUERY SELECT m.id,m.sender_id,u.display_name,
         CASE WHEN m.recalled_at IS NULL THEN m.body ELSE NULL END,
         CASE WHEN m.recalled_at IS NULL AND reply.sent_at>=v_joined THEN m.reply_to_id ELSE NULL END,
         m.sent_at,m.recalled_at,
         coalesce(m.recalled_at IS NULL AND reply.sent_at>=v_joined AND reply.recalled_at IS NOT NULL,false),
         CASE WHEN m.recalled_at IS NULL THEN coalesce((SELECT jsonb_agg(jsonb_build_object(
             'user_id',r.user_id,'reaction',r.reaction,'created_at',r.created_at))
           FROM chat_reactions r WHERE r.room_id=m.room_id AND r.message_id=m.id),'[]'::jsonb)
           ELSE '[]'::jsonb END,
         CASE WHEN m.recalled_at IS NULL THEN coalesce((SELECT jsonb_agg(jsonb_build_object(
             'id',a.id,'mime_type',a.mime_type,'bytes',a.bytes))
           FROM chat_attachments a WHERE a.room_id=m.room_id AND a.message_id=m.id),'[]'::jsonb)
           ELSE '[]'::jsonb END,
         CASE WHEN m.recalled_at IS NULL THEN coalesce((SELECT jsonb_agg(jsonb_build_object(
              'recipe_id',s.recipe_id,'meal_plan_id',s.meal_plan_id,'shopping_list_id',s.shopping_list_id,'snapshot',s.snapshot))
           FROM chat_shares s WHERE s.room_id=m.room_id AND s.message_id=m.id
             AND (s.recipe_id IS NULL OR EXISTS (SELECT 1 FROM recipes r WHERE r.id=s.recipe_id AND r.validation_status='validated'
                AND (r.visibility='public' OR (r.visibility='space' AND r.space_id=s.space_id))))
             AND (s.meal_plan_id IS NULL OR EXISTS(SELECT 1 FROM meal_plans p WHERE p.id=s.meal_plan_id AND p.space_id=s.space_id))
             AND (s.shopping_list_id IS NULL OR EXISTS(SELECT 1 FROM shopping_lists l WHERE l.id=s.shopping_list_id AND l.space_id=s.space_id))
           ),'[]'::jsonb) ELSE '[]'::jsonb END
      FROM chat_messages m JOIN app_users u ON u.id=m.sender_id
      LEFT JOIN chat_messages reply ON reply.room_id=m.room_id AND reply.id=m.reply_to_id
      WHERE m.room_id=p_room AND m.sent_at>=v_joined AND
          (p_before_time IS NULL OR (m.sent_at,m.id)<(p_before_time,p_before_id))
      ORDER BY m.sent_at DESC,m.id DESC LIMIT p_limit;
END $$;

-- Privacy-preserving recall updates for already paged-in messages. Since is
-- oldest sent_at in the client's loaded range, not a new membership boundary.
CREATE OR REPLACE FUNCTION bep_nha.read_chat_recalled_v15(p_room uuid,p_actor uuid,p_since timestamptz)
RETURNS TABLE(message_id uuid,recalled_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,bep_nha,pg_temp AS $$
DECLARE v_joined timestamptz;
BEGIN
    v_joined:=chat_joined_at(p_room,p_actor,false);
    RETURN QUERY SELECT m.id,m.recalled_at FROM chat_messages m
      WHERE m.room_id=p_room AND m.sent_at>=greatest(v_joined,p_since) AND m.recalled_at IS NOT NULL;
END $$;

CREATE OR REPLACE FUNCTION bep_nha.schema_chat_recall_v15() RETURNS integer
LANGUAGE sql IMMUTABLE SET search_path TO pg_catalog,bep_nha,pg_temp AS $$ SELECT 14 $$;

REVOKE ALL ON FUNCTION bep_nha.recall_chat_message(uuid,uuid,uuid,boolean),
 bep_nha.read_chat_messages_v15(uuid,uuid,timestamptz,uuid,integer),
 bep_nha.read_chat_recalled_v15(uuid,uuid,timestamptz),bep_nha.schema_chat_recall_v15()
 FROM PUBLIC,anon,authenticated,service_role,bep_nha_worker;
GRANT EXECUTE ON FUNCTION bep_nha.recall_chat_message(uuid,uuid,uuid,boolean),
 bep_nha.read_chat_messages_v15(uuid,uuid,timestamptz,uuid,integer),
 bep_nha.read_chat_recalled_v15(uuid,uuid,timestamptz),bep_nha.schema_chat_recall_v15()
 TO bep_nha_backend;
COMMIT;
