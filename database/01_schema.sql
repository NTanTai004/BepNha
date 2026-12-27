-- Bếp Nhà v0.5 — PostgreSQL 15+ / Supabase
-- Phase 1: schema. Run only on an empty project; this is not a destructive reset.
BEGIN;
CREATE SCHEMA bep_nha;
REVOKE ALL ON SCHEMA bep_nha FROM PUBLIC;
SET LOCAL search_path TO bep_nha, pg_catalog;

-- ----- D1. Identity, household membership, personal preferences -----
CREATE TABLE app_users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    auth_user_id uuid UNIQUE, -- production: NOT NULL and FK to Supabase auth.users (03_supabase.sql)
    display_name text NOT NULL CHECK (length(trim(display_name)) BETWEEN 1 AND 120),
    role text NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
    avatar_object_key text,
    created_at timestamptz NOT NULL DEFAULT now(),
    disabled_at timestamptz
);
CREATE TABLE user_preferences (
    user_id uuid PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
    goal text NOT NULL DEFAULT 'use_soon' CHECK (goal IN ('use_soon','no_purchase','quick','budget','taste')),
    max_cook_minutes integer CHECK (max_cook_minutes > 0),
    locale text NOT NULL DEFAULT 'vi-VN',
    timezone text NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE spaces (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid NOT NULL REFERENCES app_users(id),
    kind text NOT NULL CHECK (kind IN ('personal','household')),
    name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
    timezone text NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
    created_at timestamptz NOT NULL DEFAULT now(),
    archived_at timestamptz,
    UNIQUE (id, owner_id)
);
CREATE UNIQUE INDEX uq_personal_space_owner ON spaces(owner_id) WHERE kind='personal';
CREATE TABLE space_members (
    space_id uuid NOT NULL REFERENCES spaces(id),
    user_id uuid NOT NULL REFERENCES app_users(id),
    role text NOT NULL CHECK (role IN ('owner','member','viewer')),
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','revoked')),
    joined_at timestamptz NOT NULL DEFAULT now(), -- start of CURRENT membership interval; reset on rejoin
    revoked_at timestamptz,
    PRIMARY KEY (space_id,user_id),
    CHECK ((status='active' AND revoked_at IS NULL) OR
           (status='revoked' AND revoked_at IS NOT NULL AND revoked_at>=joined_at)),
    CHECK (role <> 'owner' OR status='active')
);
CREATE UNIQUE INDEX uq_space_active_owner ON space_members(space_id) WHERE role='owner';
CREATE INDEX ix_members_user ON space_members(user_id,status);
ALTER TABLE spaces ADD CONSTRAINT fk_space_owner_member
    FOREIGN KEY(id,owner_id) REFERENCES space_members(space_id,user_id) DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE space_invitations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    space_id uuid NOT NULL REFERENCES spaces(id),
    invited_by uuid NOT NULL,
    invited_user_id uuid REFERENCES app_users(id),
    invitee_email text,
    token_digest text NOT NULL UNIQUE,
    intended_role text NOT NULL CHECK (intended_role IN ('member','viewer')),
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','revoked','expired')),
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    accepted_at timestamptz,
    FOREIGN KEY (space_id,invited_by) REFERENCES space_members(space_id,user_id),
    CHECK (invited_user_id IS NOT NULL OR invitee_email IS NOT NULL),
    CHECK (expires_at > created_at),
    CHECK ((status='accepted')=(accepted_at IS NOT NULL))
);
CREATE TABLE user_widget_settings (
    user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
    widget_code text NOT NULL CHECK (widget_code IN ('today','expiring','pantry','shopping','stats','family')),
    position smallint NOT NULL CHECK (position >=0),
    visible boolean NOT NULL DEFAULT true,
    PRIMARY KEY (user_id,widget_code),
    UNIQUE (user_id,position) DEFERRABLE INITIALLY IMMEDIATE
);

-- ----- D2. Reference catalogs and storage -----
CREATE TABLE categories (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL UNIQUE CHECK (length(trim(name)) BETWEEN 1 AND 100),
    active boolean NOT NULL DEFAULT true
);
CREATE TABLE units (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    symbol text NOT NULL UNIQUE,
    dimension text NOT NULL CHECK (dimension IN ('mass','volume','count')),
    factor_to_base numeric(18,6) NOT NULL CHECK (factor_to_base > 0),
    active boolean NOT NULL DEFAULT true
);
CREATE TABLE foods (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    space_id uuid REFERENCES spaces(id), -- NULL = shared global catalog; custom foods scoped to a space
    created_by uuid REFERENCES app_users(id),
    category_id uuid NOT NULL REFERENCES categories(id),
    base_unit_id uuid NOT NULL REFERENCES units(id),
    name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 150),
    image_object_key text,
    active boolean NOT NULL DEFAULT true,
    CHECK (space_id IS NULL OR created_by IS NOT NULL)
);
CREATE UNIQUE INDEX uq_food_global_name ON foods(lower(name)) WHERE space_id IS NULL;
CREATE UNIQUE INDEX uq_food_private_name ON foods(space_id,lower(name)) WHERE space_id IS NOT NULL;
CREATE INDEX ix_food_category ON foods(category_id);
CREATE TABLE food_aliases (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    food_id uuid NOT NULL REFERENCES foods(id),
    alias text NOT NULL CHECK (length(trim(alias)) BETWEEN 1 AND 150),
    locale text NOT NULL DEFAULT 'vi-VN'
);
CREATE UNIQUE INDEX uq_food_alias ON food_aliases(food_id,lower(alias),locale);
CREATE TABLE barcode_products (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    barcode text NOT NULL UNIQUE CHECK (barcode ~ '^[0-9]{8,14}$'),
    food_id uuid NOT NULL REFERENCES foods(id),
    brand text,
    product_name text NOT NULL,
    package_quantity numeric(18,6) CHECK (package_quantity > 0),
    package_unit_id uuid REFERENCES units(id),
    source_name text NOT NULL,
    source_url text,
    verified_at timestamptz,
    CHECK ((package_quantity IS NULL)=(package_unit_id IS NULL))
);
CREATE TABLE storage_locations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    space_id uuid NOT NULL REFERENCES spaces(id),
    name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 100),
    storage_type text NOT NULL CHECK (storage_type IN ('pantry','refrigerated','frozen','other')),
    active boolean NOT NULL DEFAULT true,
    UNIQUE(space_id,id),
    UNIQUE(space_id,name)
);
CREATE TABLE storage_guidelines (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    food_id uuid NOT NULL REFERENCES foods(id),
    storage_type text NOT NULL CHECK (storage_type IN ('pantry','refrigerated','frozen','other')),
    preparation_state text NOT NULL DEFAULT 'unspecified',
    duration_days integer NOT NULL CHECK (duration_days > 0),
    source_title text NOT NULL CHECK (length(trim(source_title)) > 0),
    source_url text NOT NULL CHECK (length(trim(source_url)) > 0),
    accessed_on date NOT NULL,
    notes text,
    active boolean NOT NULL DEFAULT true
);
CREATE INDEX ix_guideline_food_storage ON storage_guidelines(food_id,storage_type) WHERE active;
CREATE TABLE stock_thresholds (
    space_id uuid NOT NULL REFERENCES spaces(id),
    food_id uuid NOT NULL REFERENCES foods(id),
    min_qty_base numeric(18,6) NOT NULL CHECK (min_qty_base>=0),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(space_id,food_id)
);
CREATE TABLE user_food_preferences (
    user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
    food_id uuid NOT NULL REFERENCES foods(id),
    preference text NOT NULL CHECK (preference IN ('like','dislike','avoid','allergy')),
    note text,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id,food_id)
);

-- ----- D3. Draft intake, operations, stock lots, immutable ledger -----
CREATE TABLE stock_operations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    space_id uuid NOT NULL REFERENCES spaces(id),
    actor_id uuid NOT NULL,
    request_key uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('intake','purchase','cook','adjust','discard','consume')),
    reason text,
    request_context jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(request_context)='object'), -- safe IDs/quantities for idempotency conflict detection
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE(space_id,id),
    UNIQUE(space_id,request_key),
    FOREIGN KEY (space_id,actor_id) REFERENCES space_members(space_id,user_id)
);
CREATE TABLE intake_batches (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    space_id uuid NOT NULL REFERENCES spaces(id),
    created_by uuid NOT NULL,
    confirmed_by uuid,
    method text NOT NULL CHECK (method IN ('manual','receipt','barcode','photo','purchase')),
    request_key uuid NOT NULL,
    source_object_key text, -- private storage key, not a public URL
    source_fingerprint text, -- reconciliation candidate, never unconditional merge
    status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','confirmed','cancelled')),
    revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    confirmed_at timestamptz,
    operation_id uuid UNIQUE,
    UNIQUE(space_id,id),
    UNIQUE(space_id,request_key),
    FOREIGN KEY (space_id,created_by) REFERENCES space_members(space_id,user_id),
    FOREIGN KEY (space_id,confirmed_by) REFERENCES space_members(space_id,user_id),
    FOREIGN KEY (space_id,operation_id) REFERENCES stock_operations(space_id,id),
    CHECK ((status='confirmed')=(confirmed_at IS NOT NULL)),
    CHECK ((status='confirmed')=(confirmed_by IS NOT NULL)),
    CHECK ((status='confirmed')=(operation_id IS NOT NULL))
);
CREATE TABLE intake_lines (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    space_id uuid NOT NULL,
    batch_id uuid NOT NULL,
    line_no integer NOT NULL CHECK (line_no > 0),
    raw_name text,
    food_id uuid REFERENCES foods(id),
    quantity_input numeric(18,6) CHECK (quantity_input > 0),
    input_unit_id uuid REFERENCES units(id),
    normalized_qty numeric(18,6) CHECK (normalized_qty > 0), -- computed only at confirmation, in food.base_unit_id
    is_estimated boolean NOT NULL DEFAULT false,
    location_id uuid,
    acquired_on date,
    actual_expiry_on date, -- independently confirmed actual label expiry
    reference_use_by_on date, -- informational estimate, not safety certification
    reference_guideline_id uuid REFERENCES storage_guidelines(id),
    reference_note text, -- source and manual corrections, when no guideline row
    total_price numeric(18,2) CHECK (total_price >= 0),
    currency char(3) CHECK (currency ~ '^[A-Z]{3}$'),
    shopping_item_id uuid, -- added FK below: explicit reconciliation, never inferred by OCR alone
    state text NOT NULL DEFAULT 'needs_review' CHECK (state IN ('needs_review','accepted','skipped')),
    recognized_payload jsonb CHECK (recognized_payload IS NULL OR jsonb_typeof(recognized_payload)='object'),
    UNIQUE(space_id,id),
    UNIQUE(batch_id,line_no),
    UNIQUE(batch_id,shopping_item_id),
    FOREIGN KEY (space_id,batch_id) REFERENCES intake_batches(space_id,id),
    FOREIGN KEY (space_id,location_id) REFERENCES storage_locations(space_id,id),
    CHECK ((total_price IS NULL)=(currency IS NULL)),
    CHECK (reference_use_by_on IS NOT NULL OR (reference_guideline_id IS NULL AND reference_note IS NULL)),
    CHECK (reference_use_by_on IS NULL OR reference_guideline_id IS NOT NULL OR nullif(trim(reference_note),'') IS NOT NULL)
);
CREATE TABLE inventory_lots (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    space_id uuid NOT NULL REFERENCES spaces(id),
    food_id uuid NOT NULL REFERENCES foods(id),
    location_id uuid NOT NULL,
    intake_line_id uuid UNIQUE,
    original_qty numeric(18,6) NOT NULL CHECK (original_qty > 0),
    remaining_qty numeric(18,6) NOT NULL CHECK (remaining_qty >= 0 AND remaining_qty <= original_qty),
    is_estimated boolean NOT NULL DEFAULT false,
    acquired_on date NOT NULL,
    actual_expiry_on date,
    reference_use_by_on date,
    reference_guideline_id uuid REFERENCES storage_guidelines(id),
    reference_note text,
    total_price numeric(18,2) CHECK (total_price >= 0),
    currency char(3) CHECK (currency ~ '^[A-Z]{3}$'),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE(space_id,id),
    FOREIGN KEY (space_id,location_id) REFERENCES storage_locations(space_id,id),
    FOREIGN KEY (space_id,intake_line_id) REFERENCES intake_lines(space_id,id),
    CHECK ((total_price IS NULL)=(currency IS NULL)),
    CHECK (reference_use_by_on IS NOT NULL OR (reference_guideline_id IS NULL AND reference_note IS NULL)),
    CHECK (reference_use_by_on IS NULL OR reference_guideline_id IS NOT NULL OR nullif(trim(reference_note),'') IS NOT NULL)
);
CREATE INDEX ix_stock_fefo ON inventory_lots(space_id,food_id,
    (coalesce(actual_expiry_on,reference_use_by_on)),acquired_on,id) WHERE remaining_qty > 0;
CREATE INDEX ix_stock_actual_expiry ON inventory_lots(space_id,actual_expiry_on) WHERE remaining_qty>0;
CREATE INDEX ix_stock_reference_expiry ON inventory_lots(space_id,reference_use_by_on) WHERE remaining_qty>0 AND actual_expiry_on IS NULL;
CREATE TABLE inventory_movements (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    space_id uuid NOT NULL,
    lot_id uuid NOT NULL,
    operation_id uuid NOT NULL,
    delta_qty numeric(18,6) NOT NULL CHECK (delta_qty<>0),
    is_estimated boolean NOT NULL DEFAULT false,
    quantity_after numeric(18,6) NOT NULL CHECK (quantity_after >=0),
    cost_amount numeric(18,2) CHECK (cost_amount >=0),
    currency char(3) CHECK (currency ~ '^[A-Z]{3}$'),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY (space_id,lot_id) REFERENCES inventory_lots(space_id,id),
    FOREIGN KEY (space_id,operation_id) REFERENCES stock_operations(space_id,id),
    CHECK ((cost_amount IS NULL)=(currency IS NULL)),
    UNIQUE(operation_id,lot_id)
);
CREATE INDEX ix_movement_space_time ON inventory_movements(space_id,created_at);
CREATE INDEX ix_movement_lot_time ON inventory_movements(lot_id,created_at);

-- ----- D4. Recipes and PRIVATE AI history -----
CREATE TABLE recipes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    space_id uuid REFERENCES spaces(id),
    created_by uuid REFERENCES app_users(id),
    name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 200),
    visibility text NOT NULL DEFAULT 'space' CHECK (visibility IN ('public','space','private')),
    source text NOT NULL CHECK (source IN ('seed','user','ai')),
    validation_status text NOT NULL DEFAULT 'draft' CHECK (validation_status IN ('draft','validated','rejected')),
    base_servings numeric(9,3) NOT NULL CHECK (base_servings>0),
    cook_minutes integer CHECK (cook_minutes>0),
    image_object_key text,
    source_url text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((visibility='public' AND space_id IS NULL) OR
           (visibility IN ('space','private') AND space_id IS NOT NULL AND created_by IS NOT NULL)),
    CHECK (source='seed' OR created_by IS NOT NULL)
);
CREATE INDEX ix_recipe_visibility ON recipes(visibility,space_id,validation_status);
CREATE TABLE recipe_ingredients (
    recipe_id uuid NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    food_id uuid NOT NULL REFERENCES foods(id),
    quantity_base numeric(18,6) NOT NULL CHECK (quantity_base>0), -- in foods.base_unit_id for recipe.base_servings
    optional boolean NOT NULL DEFAULT false,
    note text,
    PRIMARY KEY(recipe_id,food_id)
);
CREATE TABLE recipe_steps (
    recipe_id uuid NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    step_no integer NOT NULL CHECK (step_no>0),
    instruction text NOT NULL CHECK (length(trim(instruction))>0),
    minutes integer CHECK (minutes>=0),
    PRIMARY KEY(recipe_id,step_no)
);
CREATE TABLE ai_conversations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    space_id uuid NOT NULL,
    user_id uuid NOT NULL,
    title text,
    created_at timestamptz NOT NULL DEFAULT now(),
    archived_at timestamptz,
    UNIQUE(id,space_id,user_id),
    FOREIGN KEY(space_id,user_id) REFERENCES space_members(space_id,user_id)
);
CREATE INDEX ix_ai_user_space ON ai_conversations(user_id,space_id,created_at);
CREATE TABLE ai_messages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id uuid NOT NULL,
    space_id uuid NOT NULL,
    user_id uuid NOT NULL,
    role text NOT NULL CHECK (role IN ('user','assistant')),
    content text NOT NULL,
    client_request_key uuid,
    structured_result jsonb CHECK (structured_result IS NULL OR jsonb_typeof(structured_result)='object'),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY(conversation_id,space_id,user_id) REFERENCES ai_conversations(id,space_id,user_id),
    UNIQUE(conversation_id,client_request_key)
);
CREATE INDEX ix_ai_history ON ai_messages(conversation_id,created_at,id);

-- ----- D5. Meal plans, shopping lists and cooking -----
CREATE TABLE meal_plans (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    space_id uuid NOT NULL REFERENCES spaces(id),
    created_by uuid NOT NULL,
    name text NOT NULL CHECK (length(trim(name))>0),
    source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','ai')),
    period_type text NOT NULL CHECK (period_type IN ('day','week')),
    start_on date NOT NULL,
    end_on date NOT NULL,
    status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','archived')),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(space_id,id),
    FOREIGN KEY(space_id,created_by) REFERENCES space_members(space_id,user_id),
    CHECK ((period_type='day' AND end_on=start_on) OR (period_type='week' AND end_on=start_on+6))
);
CREATE TABLE meal_entries (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    space_id uuid NOT NULL,
    plan_id uuid NOT NULL,
    recipe_id uuid NOT NULL REFERENCES recipes(id),
    meal_on date NOT NULL,
    slot text NOT NULL CHECK (slot IN ('breakfast','lunch','dinner')),
    servings numeric(9,3) NOT NULL CHECK (servings>0),
    title_snapshot text NOT NULL,
    revision integer NOT NULL DEFAULT 1 CHECK (revision>0),
    status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','cooked','cancelled')),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(space_id,id),
    FOREIGN KEY(space_id,plan_id) REFERENCES meal_plans(space_id,id)
);
CREATE INDEX ix_meal_planned ON meal_entries(space_id,meal_on,slot) WHERE status='planned';
CREATE TABLE meal_entry_ingredients (
    space_id uuid NOT NULL,
    meal_entry_id uuid NOT NULL,
    food_id uuid NOT NULL REFERENCES foods(id),
    planned_qty_base numeric(18,6) NOT NULL CHECK (planned_qty_base>0), -- already scaled to planned servings
    optional boolean NOT NULL DEFAULT false,
    PRIMARY KEY(meal_entry_id,food_id),
    FOREIGN KEY(space_id,meal_entry_id) REFERENCES meal_entries(space_id,id)
);
CREATE TABLE meal_diners (
    space_id uuid NOT NULL,
    meal_entry_id uuid NOT NULL,
    user_id uuid NOT NULL,
    serving_factor numeric(9,3) NOT NULL DEFAULT 1 CHECK (serving_factor>0),
    PRIMARY KEY(meal_entry_id,user_id),
    FOREIGN KEY(space_id,meal_entry_id) REFERENCES meal_entries(space_id,id),
    FOREIGN KEY(space_id,user_id) REFERENCES space_members(space_id,user_id)
);
CREATE TABLE cooking_confirmations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    space_id uuid NOT NULL,
    meal_entry_id uuid NOT NULL UNIQUE,
    operation_id uuid NOT NULL UNIQUE,
    confirmed_by uuid NOT NULL,
    confirmed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE(space_id,id),
    FOREIGN KEY(space_id,meal_entry_id) REFERENCES meal_entries(space_id,id),
    FOREIGN KEY(space_id,operation_id) REFERENCES stock_operations(space_id,id),
    FOREIGN KEY(space_id,confirmed_by) REFERENCES space_members(space_id,user_id)
);
CREATE TABLE cooking_lines (
    space_id uuid NOT NULL,
    confirmation_id uuid NOT NULL,
    food_id uuid NOT NULL REFERENCES foods(id),
    used_qty_base numeric(18,6) NOT NULL CHECK (used_qty_base>=0),
    is_estimated boolean NOT NULL DEFAULT false,
    PRIMARY KEY(confirmation_id,food_id),
    FOREIGN KEY(space_id,confirmation_id) REFERENCES cooking_confirmations(space_id,id)
);

CREATE TABLE shopping_lists (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    space_id uuid NOT NULL REFERENCES spaces(id),
    created_by uuid NOT NULL,
    name text NOT NULL CHECK (length(trim(name))>0),
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','archived')),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(space_id,id),
    FOREIGN KEY(space_id,created_by) REFERENCES space_members(space_id,user_id)
);
CREATE TABLE shopping_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    space_id uuid NOT NULL,
    list_id uuid NOT NULL,
    food_id uuid NOT NULL REFERENCES foods(id),
    origin text NOT NULL DEFAULT 'manual' CHECK (origin IN ('manual','plan','low_stock')),
    needed_qty_base numeric(18,6) NOT NULL CHECK (needed_qty_base>0),
    is_estimated boolean NOT NULL DEFAULT false,
    estimated_total_price numeric(18,2) CHECK (estimated_total_price>=0),
    currency char(3) CHECK (currency ~ '^[A-Z]{3}$'),
    checked_at timestamptz,
    checked_by uuid,
    imported_at timestamptz,
    imported_batch_id uuid,
    UNIQUE(space_id,id),
    FOREIGN KEY(space_id,list_id) REFERENCES shopping_lists(space_id,id),
    FOREIGN KEY(space_id,checked_by) REFERENCES space_members(space_id,user_id),
    FOREIGN KEY(space_id,imported_batch_id) REFERENCES intake_batches(space_id,id),
    CHECK ((estimated_total_price IS NULL)=(currency IS NULL)),
    CHECK ((checked_at IS NULL)=(checked_by IS NULL)),
    CHECK ((imported_at IS NULL)=(imported_batch_id IS NULL))
);
CREATE INDEX ix_shopping_list ON shopping_items(list_id,checked_at);
CREATE TABLE shopping_item_meals (
    space_id uuid NOT NULL,
    shopping_item_id uuid NOT NULL,
    meal_entry_id uuid NOT NULL,
    linked_qty_base numeric(18,6) NOT NULL CHECK (linked_qty_base>0),
    PRIMARY KEY(shopping_item_id,meal_entry_id),
    FOREIGN KEY(space_id,shopping_item_id) REFERENCES shopping_items(space_id,id),
    FOREIGN KEY(space_id,meal_entry_id) REFERENCES meal_entries(space_id,id)
);
ALTER TABLE intake_lines ADD CONSTRAINT fk_intake_line_shopping
    FOREIGN KEY(space_id,shopping_item_id) REFERENCES shopping_items(space_id,id);

-- ----- D6. Group chat; only message sent_at >= CURRENT active joined_at is visible -----
CREATE TABLE chat_rooms (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    space_id uuid NOT NULL UNIQUE REFERENCES spaces(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(id,space_id)
);
CREATE TABLE chat_members (
    room_id uuid NOT NULL,
    space_id uuid NOT NULL,
    user_id uuid NOT NULL,
    last_read_message_id uuid,
    muted boolean NOT NULL DEFAULT false,
    muted_until timestamptz,
    PRIMARY KEY(room_id,user_id),
    FOREIGN KEY(room_id,space_id) REFERENCES chat_rooms(id,space_id),
    FOREIGN KEY(space_id,user_id) REFERENCES space_members(space_id,user_id)
);
CREATE TABLE chat_messages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id uuid NOT NULL,
    space_id uuid NOT NULL,
    sender_id uuid NOT NULL,
    client_request_key uuid NOT NULL,
    body text CHECK (length(body)<=4000), -- may be NULL when attaching or sharing; service ensures nonempty message
    reply_to_id uuid,
    sent_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE(room_id,id),
    UNIQUE(room_id,sender_id,client_request_key),
    FOREIGN KEY(room_id,space_id) REFERENCES chat_rooms(id,space_id),
    FOREIGN KEY(space_id,sender_id) REFERENCES space_members(space_id,user_id),
    FOREIGN KEY(room_id,reply_to_id) REFERENCES chat_messages(room_id,id),
    CHECK (reply_to_id IS NULL OR reply_to_id <> id)
);
ALTER TABLE chat_members ADD CONSTRAINT fk_chat_last_read
    FOREIGN KEY(room_id,last_read_message_id) REFERENCES chat_messages(room_id,id);
CREATE INDEX ix_chat_history ON chat_messages(room_id,sent_at DESC,id DESC);
CREATE TABLE chat_attachments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id uuid NOT NULL,
    message_id uuid NOT NULL,
    object_key text NOT NULL UNIQUE,
    mime_type text NOT NULL CHECK (mime_type IN ('image/jpeg','image/png','image/webp')),
    bytes integer NOT NULL CHECK (bytes BETWEEN 1 AND 10485760),
    FOREIGN KEY(room_id,message_id) REFERENCES chat_messages(room_id,id)
);
CREATE TABLE chat_reactions (
    room_id uuid NOT NULL,
    space_id uuid NOT NULL,
    message_id uuid NOT NULL,
    user_id uuid NOT NULL,
    reaction text NOT NULL CHECK (length(reaction) BETWEEN 1 AND 32),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(message_id,user_id,reaction),
    FOREIGN KEY(room_id,space_id) REFERENCES chat_rooms(id,space_id),
    FOREIGN KEY(room_id,message_id) REFERENCES chat_messages(room_id,id),
    FOREIGN KEY(space_id,user_id) REFERENCES space_members(space_id,user_id)
);
CREATE TABLE chat_pins (
    room_id uuid NOT NULL,
    space_id uuid NOT NULL,
    message_id uuid NOT NULL UNIQUE,
    pinned_by uuid NOT NULL,
    pinned_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(room_id,message_id),
    FOREIGN KEY(room_id,space_id) REFERENCES chat_rooms(id,space_id),
    FOREIGN KEY(room_id,message_id) REFERENCES chat_messages(room_id,id),
    FOREIGN KEY(space_id,pinned_by) REFERENCES space_members(space_id,user_id)
);
CREATE TABLE chat_shares (
    message_id uuid PRIMARY KEY,
    room_id uuid NOT NULL,
    space_id uuid NOT NULL,
    recipe_id uuid REFERENCES recipes(id),
    meal_plan_id uuid,
    shopping_list_id uuid,
    snapshot jsonb CHECK (snapshot IS NULL OR jsonb_typeof(snapshot)='object'),
    FOREIGN KEY(room_id,space_id) REFERENCES chat_rooms(id,space_id),
    FOREIGN KEY(room_id,message_id) REFERENCES chat_messages(room_id,id),
    FOREIGN KEY(space_id,meal_plan_id) REFERENCES meal_plans(space_id,id),
    FOREIGN KEY(space_id,shopping_list_id) REFERENCES shopping_lists(space_id,id),
    CHECK (num_nonnulls(recipe_id,meal_plan_id,shopping_list_id)=1)
);

-- ----- D7. Notifications, device registration, audit -----
CREATE TABLE notification_preferences (
    user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
    kind text NOT NULL CHECK (kind IN ('expiry','reference_date','low_stock','meal_reminder','chat')),
    in_app_enabled boolean NOT NULL DEFAULT true,
    push_enabled boolean NOT NULL DEFAULT false,
    quiet_from time,
    quiet_until time,
    lead_hours integer CHECK (lead_hours>=0),
    PRIMARY KEY(user_id,kind),
    CHECK ((quiet_from IS NULL)=(quiet_until IS NULL))
);
CREATE TABLE notifications (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES app_users(id),
    space_id uuid,
    kind text NOT NULL CHECK (kind IN ('expiry','reference_date','low_stock','meal_reminder','chat')),
    dedupe_key text NOT NULL,
    title text NOT NULL,
    body text,
    lot_id uuid,
    meal_entry_id uuid,
    chat_room_id uuid,
    chat_message_id uuid,
    read_at timestamptz,
    push_state text NOT NULL DEFAULT 'not_requested' CHECK (push_state IN ('not_requested','pending','sent','failed','suppressed')),
    push_sent_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE(user_id,dedupe_key),
    UNIQUE(id,user_id),
    FOREIGN KEY(space_id,user_id) REFERENCES space_members(space_id,user_id),
    FOREIGN KEY(space_id,lot_id) REFERENCES inventory_lots(space_id,id),
    FOREIGN KEY(space_id,meal_entry_id) REFERENCES meal_entries(space_id,id),
    FOREIGN KEY(chat_room_id,space_id) REFERENCES chat_rooms(id,space_id),
    FOREIGN KEY(chat_room_id,chat_message_id) REFERENCES chat_messages(room_id,id),
    CHECK ((chat_room_id IS NULL)=(chat_message_id IS NULL)),
    CHECK (num_nonnulls(lot_id,meal_entry_id,chat_message_id)<=1),
    CHECK (num_nonnulls(lot_id,meal_entry_id,chat_message_id)=0 OR space_id IS NOT NULL),
    CHECK (kind<>'chat' OR chat_message_id IS NOT NULL)
);
CREATE INDEX ix_notifications_user_time ON notifications(user_id,created_at DESC);
CREATE TABLE push_subscriptions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
    endpoint text NOT NULL UNIQUE,
    p256dh text NOT NULL,
    auth_secret text NOT NULL,
    enabled boolean NOT NULL DEFAULT true,
    last_seen_at timestamptz NOT NULL DEFAULT now(),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(id,user_id)
);
CREATE TABLE push_deliveries (
    notification_id uuid NOT NULL,
    subscription_id uuid NOT NULL,
    user_id uuid NOT NULL,
    status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sent','failed','suppressed')),
    attempt_count integer NOT NULL DEFAULT 0 CHECK(attempt_count>=0),
    last_attempt_at timestamptz,
    sent_at timestamptz,
    provider_message_id text,
    PRIMARY KEY(notification_id,subscription_id),
    FOREIGN KEY(notification_id,user_id) REFERENCES notifications(id,user_id),
    FOREIGN KEY(subscription_id,user_id) REFERENCES push_subscriptions(id,user_id),
    CHECK ((status='sent')=(sent_at IS NOT NULL))
);
CREATE TABLE audit_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id uuid REFERENCES app_users(id),
    space_id uuid REFERENCES spaces(id),
    event_type text NOT NULL,
    entity_type text NOT NULL,
    entity_id uuid,
    metadata jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(metadata)='object'),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX ix_audit_actor_time ON audit_logs(actor_id,created_at DESC);
CREATE INDEX ix_audit_space_time ON audit_logs(space_id,created_at DESC);

-- Default sequence/function privileges kept private in step 02.
REVOKE ALL ON ALL TABLES IN SCHEMA bep_nha FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA bep_nha REVOKE ALL ON TABLES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA bep_nha REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
COMMIT;
