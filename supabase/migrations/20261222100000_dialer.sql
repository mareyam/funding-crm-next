-- Dialer: calling sessions, calling lists, call log additions
-- The `calls` table already exists (called_at, name, phone, outcome, duration_sec, by_member, notes).
-- We add: dialer_sessions (a calling session), dialer_lists (saved lead lists), and extra columns on calls.

-- Dialer sessions: a rep starts a session, dials through a list
CREATE TABLE IF NOT EXISTS dialer_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  code text NOT NULL,
  name text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'stopped' CHECK (status IN ('active','paused','stopped','completed')),
  mode text NOT NULL DEFAULT 'power' CHECK (mode IN ('power','parallel')),
  lines int NOT NULL DEFAULT 1 CHECK (lines BETWEEN 1 AND 5),
  list_id uuid,
  started_by uuid REFERENCES members(id),
  started_at timestamptz DEFAULT now(),
  ended_at timestamptz,
  total_leads int DEFAULT 0,
  calls_made int DEFAULT 0,
  calls_connected int DEFAULT 0,
  callbacks int DEFAULT 0,
  extra jsonb DEFAULT '{}',
  created_at timestamptz DEFAULT now(),
  UNIQUE(workspace_id, code)
);

-- Dialer lists: saved lead lists for calling
CREATE TABLE IF NOT EXISTS dialer_lists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  code text NOT NULL,
  name text NOT NULL,
  description text DEFAULT '',
  filters jsonb DEFAULT '{}',
  lead_ids text[] DEFAULT '{}',
  assigned_to uuid REFERENCES members(id),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  created_by uuid REFERENCES members(id),
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  UNIQUE(workspace_id, code)
);

-- Dialer list items: individual leads in a list with position and status
CREATE TABLE IF NOT EXISTS dialer_list_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  list_id uuid NOT NULL REFERENCES dialer_lists(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces(id),
  deal_id uuid REFERENCES deals(id),
  lead_id uuid,
  phone text NOT NULL,
  name text NOT NULL DEFAULT '',
  business text DEFAULT '',
  position int NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','calling','completed','skipped','callback')),
  callback_at timestamptz,
  attempts int DEFAULT 0,
  last_outcome text,
  last_called_at timestamptz,
  notes text DEFAULT '',
  extra jsonb DEFAULT '{}',
  created_at timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_dialer_list_items_list ON dialer_list_items(list_id, position);

-- Add session_id and list_item_id to calls table for linking
ALTER TABLE calls ADD COLUMN IF NOT EXISTS session_id uuid REFERENCES dialer_sessions(id);
ALTER TABLE calls ADD COLUMN IF NOT EXISTS list_item_id uuid REFERENCES dialer_list_items(id);
ALTER TABLE calls ADD COLUMN IF NOT EXISTS qualification jsonb;

-- RLS
ALTER TABLE dialer_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE dialer_lists ENABLE ROW LEVEL SECURITY;
ALTER TABLE dialer_list_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY "ws_dialer_sessions" ON dialer_sessions FOR ALL USING (workspace_id IN (SELECT workspace_id FROM members WHERE user_id = auth.uid()));
CREATE POLICY "ws_dialer_lists" ON dialer_lists FOR ALL USING (workspace_id IN (SELECT workspace_id FROM members WHERE user_id = auth.uid()));
CREATE POLICY "ws_dialer_list_items" ON dialer_list_items FOR ALL USING (workspace_id IN (SELECT workspace_id FROM members WHERE user_id = auth.uid()));
