-- Migration: Initial schema for Jules MCP logging
-- Created: 2025-12-19

-- Sessions table: Track Jules coding sessions
CREATE TABLE IF NOT EXISTS jules_sessions (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL UNIQUE,  -- Jules session ID (e.g., sessions/abc123)
  source TEXT NOT NULL,              -- GitHub source (e.g., sources/github/owner/repo)
  title TEXT,
  starting_branch TEXT DEFAULT 'main',
  require_plan_approval INTEGER DEFAULT 0,
  status TEXT DEFAULT 'active',      -- active, completed, failed
  created_at INTEGER NOT NULL,       -- Unix timestamp
  updated_at INTEGER NOT NULL,       -- Unix timestamp
  metadata TEXT                      -- JSON metadata
);

CREATE INDEX IF NOT EXISTS idx_sessions_session_id ON jules_sessions(session_id);
CREATE INDEX IF NOT EXISTS idx_sessions_created_at ON jules_sessions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sessions_status ON jules_sessions(status);

-- MCP requests table: Log all incoming MCP requests
CREATE TABLE IF NOT EXISTS mcp_requests (
  id TEXT PRIMARY KEY,
  request_id TEXT,                   -- MCP request ID if available
  method TEXT NOT NULL,              -- HTTP method (POST, GET, etc.)
  path TEXT NOT NULL,                -- Request path (/mcp, /health)
  mcp_method TEXT,                   -- MCP method (tools/call, tools/list, etc.)
  tool_name TEXT,                    -- Tool being called (jules_create_session, etc.)
  parameters TEXT,                   -- JSON parameters
  auth_valid INTEGER,                -- 1 if auth was valid, 0 if not
  ip_address TEXT,                   -- Client IP (if available)
  user_agent TEXT,                   -- User agent
  created_at INTEGER NOT NULL,       -- Unix timestamp
  metadata TEXT                      -- JSON metadata
);

CREATE INDEX IF NOT EXISTS idx_requests_created_at ON mcp_requests(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_requests_tool_name ON mcp_requests(tool_name);
CREATE INDEX IF NOT EXISTS idx_requests_mcp_method ON mcp_requests(mcp_method);

-- MCP responses table: Log all MCP responses
CREATE TABLE IF NOT EXISTS mcp_responses (
  id TEXT PRIMARY KEY,
  request_id TEXT,                   -- References mcp_requests.id
  status_code INTEGER NOT NULL,      -- HTTP status code
  success INTEGER,                   -- 1 if successful, 0 if error
  response_data TEXT,                -- JSON response data (truncated if large)
  error_message TEXT,                -- Error message if failed
  duration_ms INTEGER,               -- Response time in milliseconds
  created_at INTEGER NOT NULL,       -- Unix timestamp
  metadata TEXT                      -- JSON metadata
);

CREATE INDEX IF NOT EXISTS idx_responses_request_id ON mcp_responses(request_id);
CREATE INDEX IF NOT EXISTS idx_responses_created_at ON mcp_responses(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_responses_success ON mcp_responses(success);

-- Jules actions table: Track actions performed by Jules
CREATE TABLE IF NOT EXISTS jules_actions (
  id TEXT PRIMARY KEY,
  session_id TEXT,                   -- Jules session ID
  mcp_request_id TEXT,               -- References mcp_requests.id
  action_type TEXT NOT NULL,         -- create_session, send_message, approve_plan, etc.
  action_data TEXT,                  -- JSON data about the action
  result TEXT,                       -- Result of the action
  success INTEGER,                   -- 1 if successful, 0 if failed
  error_message TEXT,                -- Error message if failed
  created_at INTEGER NOT NULL,       -- Unix timestamp
  metadata TEXT                      -- JSON metadata
);

CREATE INDEX IF NOT EXISTS idx_actions_session_id ON jules_actions(session_id);
CREATE INDEX IF NOT EXISTS idx_actions_created_at ON jules_actions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_actions_action_type ON jules_actions(action_type);

-- Jules messages table: Track messages to/from Jules
CREATE TABLE IF NOT EXISTS jules_messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,          -- Jules session ID
  mcp_request_id TEXT,               -- References mcp_requests.id
  direction TEXT NOT NULL,           -- 'to_jules' or 'from_jules'
  message_type TEXT,                 -- 'prompt', 'response', 'activity', etc.
  content TEXT NOT NULL,             -- Message content
  created_at INTEGER NOT NULL,       -- Unix timestamp
  metadata TEXT                      -- JSON metadata
);

CREATE INDEX IF NOT EXISTS idx_messages_session_id ON jules_messages(session_id);
CREATE INDEX IF NOT EXISTS idx_messages_created_at ON jules_messages(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_direction ON jules_messages(direction);

-- Activities table: Track Jules session activities
CREATE TABLE IF NOT EXISTS jules_activities (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,          -- Jules session ID
  activity_id TEXT,                  -- Jules activity ID
  activity_type TEXT,                -- Type of activity
  content TEXT,                      -- Activity content/description
  status TEXT,                       -- Activity status
  created_at INTEGER NOT NULL,       -- Unix timestamp
  metadata TEXT                      -- JSON metadata
);

CREATE INDEX IF NOT EXISTS idx_activities_session_id ON jules_activities(session_id);
CREATE INDEX IF NOT EXISTS idx_activities_created_at ON jules_activities(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activities_activity_type ON jules_activities(activity_type);

-- Analytics summary table: Pre-computed stats for dashboards
CREATE TABLE IF NOT EXISTS analytics_summary (
  id TEXT PRIMARY KEY,
  metric_type TEXT NOT NULL,         -- 'daily_requests', 'tool_usage', etc.
  metric_date TEXT NOT NULL,         -- Date in YYYY-MM-DD format
  metric_value INTEGER NOT NULL,     -- Count or value
  metadata TEXT,                     -- JSON metadata
  created_at INTEGER NOT NULL,       -- Unix timestamp
  updated_at INTEGER NOT NULL        -- Unix timestamp
);

CREATE INDEX IF NOT EXISTS idx_analytics_metric_type ON analytics_summary(metric_type);
CREATE INDEX IF NOT EXISTS idx_analytics_metric_date ON analytics_summary(metric_date DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_analytics_unique ON analytics_summary(metric_type, metric_date, metadata);
