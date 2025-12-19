# D1 Database Logging

The Jules MCP Server includes comprehensive logging using Cloudflare D1, a serverless SQL database. This captures all interactions, sessions, and analytics for monitoring and debugging.

## 📊 What Gets Logged

The D1 database tracks:

- ✅ **All MCP requests** - Method, path, parameters, authentication status
- ✅ **All MCP responses** - Status codes, response data, duration
- ✅ **Jules sessions** - Session creation, status, metadata
- ✅ **Jules actions** - Tool calls, results, success/failure
- ✅ **Messages to/from Jules** - Prompts, responses, plan approvals
- ✅ **Session activities** - Detailed activity logs from Jules
- ✅ **Analytics** - Usage metrics, tool usage, daily stats

## 🗄️ Database Schema

### Tables

#### `mcp_requests`
Logs all incoming MCP requests.

| Column | Type | Description |
|--------|------|-------------|
| id | TEXT | Unique request ID |
| request_id | TEXT | MCP request ID (if available) |
| method | TEXT | HTTP method (POST, GET, etc.) |
| path | TEXT | Request path (/mcp, /health) |
| mcp_method | TEXT | MCP method (tools/call, tools/list, etc.) |
| tool_name | TEXT | Tool being called |
| parameters | TEXT | JSON parameters (truncated if large) |
| auth_valid | INTEGER | 1 if auth valid, 0 if not |
| ip_address | TEXT | Client IP address |
| user_agent | TEXT | Client user agent |
| created_at | INTEGER | Unix timestamp |

#### `mcp_responses`
Logs all MCP responses.

| Column | Type | Description |
|--------|------|-------------|
| id | TEXT | Unique response ID |
| request_id | TEXT | References mcp_requests.id |
| status_code | INTEGER | HTTP status code |
| success | INTEGER | 1 if successful, 0 if error |
| response_data | TEXT | JSON response (truncated if large) |
| error_message | TEXT | Error message if failed |
| duration_ms | INTEGER | Response time in milliseconds |
| created_at | INTEGER | Unix timestamp |

#### `jules_sessions`
Tracks Jules coding sessions.

| Column | Type | Description |
|--------|------|-------------|
| id | TEXT | Unique record ID |
| session_id | TEXT | Jules session ID (e.g., sessions/abc123) |
| source | TEXT | GitHub source (e.g., sources/github/owner/repo) |
| title | TEXT | Session title |
| starting_branch | TEXT | Git branch |
| require_plan_approval | INTEGER | 1 if requires approval, 0 if not |
| status | TEXT | active, completed, failed |
| created_at | INTEGER | Unix timestamp |
| updated_at | INTEGER | Unix timestamp |
| metadata | TEXT | JSON metadata |

#### `jules_actions`
Tracks actions performed by or for Jules.

| Column | Type | Description |
|--------|------|-------------|
| id | TEXT | Unique action ID |
| session_id | TEXT | Jules session ID |
| mcp_request_id | TEXT | References mcp_requests.id |
| action_type | TEXT | Tool name (jules_create_session, etc.) |
| action_data | TEXT | JSON action data |
| result | TEXT | Action result |
| success | INTEGER | 1 if successful, 0 if failed |
| error_message | TEXT | Error message if failed |
| created_at | INTEGER | Unix timestamp |

#### `jules_messages`
Tracks messages to/from Jules.

| Column | Type | Description |
|--------|------|-------------|
| id | TEXT | Unique message ID |
| session_id | TEXT | Jules session ID |
| mcp_request_id | TEXT | References mcp_requests.id |
| direction | TEXT | 'to_jules' or 'from_jules' |
| message_type | TEXT | prompt, response, activity, etc. |
| content | TEXT | Message content |
| created_at | INTEGER | Unix timestamp |

#### `jules_activities`
Tracks Jules session activities.

| Column | Type | Description |
|--------|------|-------------|
| id | TEXT | Unique activity ID |
| session_id | TEXT | Jules session ID |
| activity_id | TEXT | Jules activity ID |
| activity_type | TEXT | Type of activity |
| content | TEXT | Activity content/description |
| status | TEXT | Activity status |
| created_at | INTEGER | Unix timestamp |

#### `analytics_summary`
Pre-computed analytics and metrics.

| Column | Type | Description |
|--------|------|-------------|
| id | TEXT | Unique record ID |
| metric_type | TEXT | daily_requests, tool_usage, etc. |
| metric_date | TEXT | Date in YYYY-MM-DD format |
| metric_value | INTEGER | Count or value |
| metadata | TEXT | JSON metadata |
| created_at | INTEGER | Unix timestamp |
| updated_at | INTEGER | Unix timestamp |

## 🚀 Setup

### 1. Database Already Created

The D1 database `jules_mcp` is already configured in `wrangler.toml`:

```toml
[[d1_databases]]
binding = "DB"
database_name = "jules_mcp"
database_id = "3133a6f2-f2dc-4a1d-9aab-ce7fb5ce9e47"
migrations_dir = "migrations"
```

### 2. Run Migrations

Apply the database schema:

```bash
# For remote (production) database
npx wrangler d1 migrations apply jules_mcp --remote

# For local development
npx wrangler d1 migrations apply jules_mcp --local
```

### 3. Verify Setup

Check that tables were created:

```bash
npx wrangler d1 execute jules_mcp --remote --command "SELECT name FROM sqlite_master WHERE type='table';"
```

Expected output should show all 7 tables:
- `mcp_requests`
- `mcp_responses`
- `jules_sessions`
- `jules_actions`
- `jules_messages`
- `jules_activities`
- `analytics_summary`

## 📈 Querying Logs

### View Recent Requests

```bash
npx wrangler d1 execute jules_mcp --remote --command \
  "SELECT * FROM mcp_requests ORDER BY created_at DESC LIMIT 10;"
```

### View Sessions

```bash
npx wrangler d1 execute jules_mcp --remote --command \
  "SELECT * FROM jules_sessions ORDER BY created_at DESC LIMIT 10;"
```

### View Messages for a Session

```bash
npx wrangler d1 execute jules_mcp --remote --command \
  "SELECT * FROM jules_messages WHERE session_id = 'sessions/YOUR_SESSION_ID' ORDER BY created_at;"
```

### View Tool Usage Analytics

```bash
npx wrangler d1 execute jules_mcp --remote --command \
  "SELECT * FROM analytics_summary WHERE metric_type = 'tool_usage' ORDER BY metric_date DESC;"
```

### View Failed Requests

```bash
npx wrangler d1 execute jules_mcp --remote --command \
  "SELECT r.*, res.error_message FROM mcp_requests r
   JOIN mcp_responses res ON r.id = res.request_id
   WHERE res.success = 0 ORDER BY r.created_at DESC LIMIT 10;"
```

### View Request/Response Performance

```bash
npx wrangler d1 execute jules_mcp --remote --command \
  "SELECT tool_name, AVG(duration_ms) as avg_ms, COUNT(*) as count
   FROM mcp_requests r JOIN mcp_responses res ON r.id = res.request_id
   WHERE tool_name IS NOT NULL GROUP BY tool_name;"
```

## 🔍 Example Queries

### Daily Request Count

```sql
SELECT
  metric_date,
  SUM(metric_value) as total_requests
FROM analytics_summary
WHERE metric_type = 'total_requests'
GROUP BY metric_date
ORDER BY metric_date DESC;
```

### Most Used Tools

```sql
SELECT
  tool_name,
  COUNT(*) as usage_count
FROM mcp_requests
WHERE tool_name IS NOT NULL
GROUP BY tool_name
ORDER BY usage_count DESC;
```

### Active Sessions

```sql
SELECT
  session_id,
  source,
  title,
  status,
  datetime(created_at, 'unixepoch') as created
FROM jules_sessions
WHERE status = 'active'
ORDER BY created_at DESC;
```

### Session Timeline

```sql
SELECT
  s.session_id,
  s.title,
  COUNT(DISTINCT m.id) as message_count,
  COUNT(DISTINCT a.id) as activity_count,
  datetime(s.created_at, 'unixepoch') as started
FROM jules_sessions s
LEFT JOIN jules_messages m ON s.session_id = m.session_id
LEFT JOIN jules_activities a ON s.session_id = a.session_id
GROUP BY s.session_id
ORDER BY s.created_at DESC;
```

### Authentication Failures

```sql
SELECT
  DATE(datetime(created_at, 'unixepoch')) as date,
  COUNT(*) as failed_auth_count
FROM mcp_requests
WHERE auth_valid = 0
GROUP BY date
ORDER BY date DESC;
```

## 🛠️ Development

### Local Development with D1

For local development, use `wrangler dev` with the `--local` flag:

```bash
# Run local server with local D1
npx wrangler dev --local

# Apply migrations to local D1
npx wrangler d1 migrations apply jules_mcp --local
```

### Environment Variables

Copy `.dev.vars.example` to `.dev.vars` for local development:

```bash
cp .dev.vars.example .dev.vars
# Edit .dev.vars with your credentials
```

## 📊 Analytics Metrics

The system automatically tracks these metrics:

| Metric Type | Description |
|-------------|-------------|
| `total_requests` | Total MCP requests per day |
| `health_checks` | Health endpoint checks per day |
| `tool_usage` | Individual tool usage counts (with metadata) |

### Custom Analytics

You can add custom analytics by calling `updateAnalytics`:

```typescript
await updateAnalytics(env.DB, {
  metricType: "custom_metric",
  metricDate: getCurrentDate(),
  value: 1,
  metadata: { key: "value" }
});
```

## 🔒 Privacy & Data Retention

### Data Truncation

Large strings are automatically truncated:
- Parameters: 50,000 characters max
- Response data: 50,000 characters max
- Message content: 100,000 characters max

### Data Retention

Consider implementing data retention policies:

```sql
-- Delete old requests (example: older than 90 days)
DELETE FROM mcp_requests
WHERE created_at < strftime('%s', 'now', '-90 days');

-- Archive old sessions
UPDATE jules_sessions
SET status = 'archived'
WHERE status = 'active'
AND created_at < strftime('%s', 'now', '-30 days');
```

## 🚨 Monitoring

### Set Up Alerts

You can use D1 queries in Cloudflare Workers to set up monitoring:

1. **High Error Rate**: Monitor failed requests
2. **Slow Responses**: Track requests > 5000ms
3. **Failed Auth Attempts**: Security monitoring
4. **Session Failures**: Track Jules session failures

### Example Health Check

```sql
SELECT
  COUNT(*) as total,
  SUM(CASE WHEN success = 0 THEN 1 ELSE 0 END) as errors,
  AVG(duration_ms) as avg_duration
FROM mcp_responses
WHERE created_at > strftime('%s', 'now', '-1 hour');
```

## 📚 Additional Resources

- [Cloudflare D1 Documentation](https://developers.cloudflare.com/d1/)
- [D1 Pricing](https://developers.cloudflare.com/d1/platform/pricing/)
- [SQL Reference](https://developers.cloudflare.com/d1/platform/client-api/)

## 🎯 Key Features

- ✅ **Automatic logging** - No manual intervention required
- ✅ **Non-blocking** - Uses `ctx.waitUntil()` for async logging
- ✅ **Error resilient** - Logging failures don't break requests
- ✅ **Comprehensive** - Tracks entire request/response lifecycle
- ✅ **Jules-aware** - Specialized logging for Jules-specific actions
- ✅ **Analytics ready** - Pre-computed metrics for dashboards

---

**Note**: The database will work in local development mode even if migrations haven't been applied remotely. Always run migrations before deploying to production.
