/**
 * D1 Database Logger
 * Handles all database operations for logging Jules MCP interactions
 */

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
  exec(query: string): Promise<D1ExecResult>;
}

export interface D1PreparedStatement {
  bind(...values: any[]): D1PreparedStatement;
  run(): Promise<D1Result>;
  all<T = unknown>(): Promise<D1Result<T>>;
  first<T = unknown>(colName?: string): Promise<T | null>;
}

export interface D1Result<T = unknown> {
  results?: T[];
  success: boolean;
  meta?: Record<string, unknown>;
  error?: string;
}

export interface D1ExecResult {
  count: number;
  duration: number;
}

/**
 * Generate a unique ID for database records
 */
function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).substring(2, 15)}`;
}

/**
 * Get current Unix timestamp
 */
function now(): number {
  return Math.floor(Date.now() / 1000);
}

/**
 * Truncate large strings for storage
 */
function truncate(str: string, maxLength: number = 10000): string {
  if (str.length <= maxLength) return str;
  return str.substring(0, maxLength) + "... [truncated]";
}

/**
 * Log an MCP request
 */
export async function logMcpRequest(
  db: D1Database | undefined,
  data: {
    method: string;
    path: string;
    mcpMethod?: string;
    toolName?: string;
    parameters?: any;
    authValid?: boolean;
    ipAddress?: string;
    userAgent?: string;
    requestId?: string;
  }
): Promise<string | null> {
  if (!db) return null;

  const id = data.requestId || generateId();

  try {
    await db
      .prepare(
        `INSERT INTO mcp_requests
        (id, request_id, method, path, mcp_method, tool_name, parameters, auth_valid, ip_address, user_agent, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        data.requestId || null,
        data.method,
        data.path,
        data.mcpMethod || null,
        data.toolName || null,
        data.parameters ? truncate(JSON.stringify(data.parameters), 50000) : null,
        data.authValid ? 1 : 0,
        data.ipAddress || null,
        data.userAgent || null,
        now()
      )
      .run();

    return id;
  } catch (error) {
    console.error("Failed to log MCP request:", error);
    return null;
  }
}

/**
 * Log an MCP response
 */
export async function logMcpResponse(
  db: D1Database | undefined,
  data: {
    requestId: string;
    statusCode: number;
    success: boolean;
    responseData?: any;
    errorMessage?: string;
    durationMs?: number;
  }
): Promise<void> {
  if (!db) return;

  try {
    await db
      .prepare(
        `INSERT INTO mcp_responses
        (id, request_id, status_code, success, response_data, error_message, duration_ms, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        generateId(),
        data.requestId,
        data.statusCode,
        data.success ? 1 : 0,
        data.responseData ? truncate(JSON.stringify(data.responseData), 50000) : null,
        data.errorMessage || null,
        data.durationMs || null,
        now()
      )
      .run();
  } catch (error) {
    console.error("Failed to log MCP response:", error);
  }
}

/**
 * Log a Jules session
 */
export async function logJulesSession(
  db: D1Database | undefined,
  data: {
    sessionId: string;
    source: string;
    title?: string;
    startingBranch?: string;
    requirePlanApproval?: boolean;
    status?: string;
    metadata?: any;
  }
): Promise<void> {
  if (!db) return;

  try {
    const timestamp = now();
    await db
      .prepare(
        `INSERT INTO jules_sessions
        (id, session_id, source, title, starting_branch, require_plan_approval, status, created_at, updated_at, metadata)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(session_id) DO UPDATE SET
          status = excluded.status,
          updated_at = excluded.updated_at,
          metadata = excluded.metadata`
      )
      .bind(
        generateId(),
        data.sessionId,
        data.source,
        data.title || null,
        data.startingBranch || "main",
        data.requirePlanApproval ? 1 : 0,
        data.status || "active",
        timestamp,
        timestamp,
        data.metadata ? JSON.stringify(data.metadata) : null
      )
      .run();
  } catch (error) {
    console.error("Failed to log Jules session:", error);
  }
}

/**
 * Log a Jules action
 */
export async function logJulesAction(
  db: D1Database | undefined,
  data: {
    sessionId?: string;
    mcpRequestId?: string;
    actionType: string;
    actionData?: any;
    result?: any;
    success: boolean;
    errorMessage?: string;
    metadata?: any;
  }
): Promise<void> {
  if (!db) return;

  try {
    await db
      .prepare(
        `INSERT INTO jules_actions
        (id, session_id, mcp_request_id, action_type, action_data, result, success, error_message, created_at, metadata)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        generateId(),
        data.sessionId || null,
        data.mcpRequestId || null,
        data.actionType,
        data.actionData ? truncate(JSON.stringify(data.actionData), 50000) : null,
        data.result ? truncate(JSON.stringify(data.result), 50000) : null,
        data.success ? 1 : 0,
        data.errorMessage || null,
        now(),
        data.metadata ? JSON.stringify(data.metadata) : null
      )
      .run();
  } catch (error) {
    console.error("Failed to log Jules action:", error);
  }
}

/**
 * Log a message to/from Jules
 */
export async function logJulesMessage(
  db: D1Database | undefined,
  data: {
    sessionId: string;
    mcpRequestId?: string;
    direction: "to_jules" | "from_jules";
    messageType?: string;
    content: string;
    metadata?: any;
  }
): Promise<void> {
  if (!db) return;

  try {
    await db
      .prepare(
        `INSERT INTO jules_messages
        (id, session_id, mcp_request_id, direction, message_type, content, created_at, metadata)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        generateId(),
        data.sessionId,
        data.mcpRequestId || null,
        data.direction,
        data.messageType || null,
        truncate(data.content, 100000),
        now(),
        data.metadata ? JSON.stringify(data.metadata) : null
      )
      .run();
  } catch (error) {
    console.error("Failed to log Jules message:", error);
  }
}

/**
 * Log Jules activities
 */
export async function logJulesActivities(
  db: D1Database | undefined,
  data: {
    sessionId: string;
    activities: Array<{
      activityId?: string;
      activityType?: string;
      content?: string;
      status?: string;
      metadata?: any;
    }>;
  }
): Promise<void> {
  if (!db || !data.activities.length) return;

  try {
    const statements = data.activities.map((activity) =>
      db
        .prepare(
          `INSERT INTO jules_activities
          (id, session_id, activity_id, activity_type, content, status, created_at, metadata)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO NOTHING`
        )
        .bind(
          activity.activityId || generateId(),
          data.sessionId,
          activity.activityId || null,
          activity.activityType || null,
          activity.content ? truncate(activity.content, 100000) : null,
          activity.status || null,
          now(),
          activity.metadata ? JSON.stringify(activity.metadata) : null
        )
    );

    await db.batch(statements);
  } catch (error) {
    console.error("Failed to log Jules activities:", error);
  }
}

/**
 * Update analytics summary
 */
export async function updateAnalytics(
  db: D1Database | undefined,
  data: {
    metricType: string;
    metricDate: string; // YYYY-MM-DD
    value: number;
    metadata?: any;
  }
): Promise<void> {
  if (!db) return;

  try {
    const timestamp = now();
    await db
      .prepare(
        `INSERT INTO analytics_summary
        (id, metric_type, metric_date, metric_value, metadata, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(metric_type, metric_date, metadata) DO UPDATE SET
          metric_value = metric_value + excluded.metric_value,
          updated_at = excluded.updated_at`
      )
      .bind(
        generateId(),
        data.metricType,
        data.metricDate,
        data.value,
        data.metadata ? JSON.stringify(data.metadata) : null,
        timestamp,
        timestamp
      )
      .run();
  } catch (error) {
    console.error("Failed to update analytics:", error);
  }
}

/**
 * Get current date in YYYY-MM-DD format
 */
export function getCurrentDate(): string {
  return new Date().toISOString().split("T")[0];
}
