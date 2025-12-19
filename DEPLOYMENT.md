# Jules MCP Server - Cloudflare Workers Deployment Guide

This guide covers deploying the Jules MCP server as a Cloudflare Worker for always-on, globally distributed access.

## 🚀 Quick Start

### Prerequisites

- [Cloudflare Account](https://dash.cloudflare.com/sign-up) (free tier works)
- [Wrangler CLI](https://developers.cloudflare.com/workers/wrangler/install-and-update/) installed
- Jules API Key from [Google AI Studio](https://aistudio.google.com/apikey)
- Node.js 18+ and npm

### 1. Install Dependencies

```bash
npm install
```

### 2. Authenticate with Cloudflare

```bash
npx wrangler login
```

This will open your browser to authenticate.

### 3. Set Secrets

Store your sensitive credentials securely:

```bash
# Required: Your Jules API key
npx wrangler secret put JULES_API_KEY
# Enter your Jules API key when prompted

# Recommended: Authentication token for MCP endpoint
npx wrangler secret put MCP_AUTH_TOKEN
# Enter a secure random token (e.g., generate with: openssl rand -hex 32)
```

### 4. Set Up D1 Database (Optional but Recommended)

The server includes comprehensive logging using Cloudflare D1. To enable it:

```bash
# Apply database migrations
npx wrangler d1 migrations apply jules_mcp --remote
```

This creates tables for logging all requests, responses, Jules sessions, messages, and analytics.

**See [D1_LOGGING.md](./D1_LOGGING.md) for detailed documentation on:**
- Database schema and tables
- Querying logs and analytics
- Session tracking
- Performance monitoring

### 5. Deploy

```bash
npm run deploy
```

Your worker will be deployed to: `https://jules-mcp.<your-subdomain>.workers.dev`

## 🔧 Configuration

### Environment Variables

Edit `wrangler.toml` to configure:

- `AUTH_DISABLED`: Set to `"true"` to disable authentication (not recommended for production)

### Secrets (via Wrangler)

- `JULES_API_KEY` (required): Your Jules API key
- `MCP_AUTH_TOKEN` (optional): Token for MCP endpoint authentication

## 📡 Endpoints

### `/mcp` - MCP Streamable HTTP Endpoint

Main endpoint for Model Context Protocol communication.

**Authentication:**
- Header: `Authorization: Bearer <MCP_AUTH_TOKEN>`
- Or: `x-mcp-auth: <MCP_AUTH_TOKEN>`

**Example with curl:**

```bash
curl -X POST https://jules-mcp.<subdomain>.workers.dev/mcp \
  -H "Authorization: Bearer <your-mcp-auth-token>" \
  -H "Content-Type: application/json" \
  -d '{
    "method": "tools/list",
    "params": {}
  }'
```

### `/health` - Health Check

Returns server status and version.

**Example:**

```bash
curl https://jules-mcp.<subdomain>.workers.dev/health
```

**Response:**

```json
{
  "ok": true,
  "service": "jules-mcp",
  "version": "0.3.0",
  "timestamp": "2025-12-19T10:30:00.000Z"
}
```

## 🤖 MCP Client Configuration

### Claude Desktop

Add to your Claude Desktop config (`~/Library/Application Support/Claude/claude_desktop_config.json` on macOS):

```json
{
  "mcpServers": {
    "jules": {
      "url": "https://jules-mcp.<subdomain>.workers.dev/mcp",
      "transport": {
        "type": "streamable-http",
        "headers": {
          "Authorization": "Bearer <your-mcp-auth-token>"
        }
      }
    }
  }
}
```

### Google AI Studio / Gemini

```json
{
  "mcp_servers": {
    "jules": {
      "endpoint": "https://jules-mcp.<subdomain>.workers.dev/mcp",
      "headers": {
        "x-mcp-auth": "<your-mcp-auth-token>"
      }
    }
  }
}
```

### Cursor / Other MCP Clients

```json
{
  "mcpServers": {
    "jules": {
      "command": "node",
      "args": ["-e", "require('http').request('https://jules-mcp.<subdomain>.workers.dev/mcp', {method: 'POST', headers: {'Authorization': 'Bearer <your-mcp-auth-token>'}})"]
    }
  }
}
```

Or use the direct HTTP endpoint configuration if supported by your client.

## 🛠️ Development

### Local Development

Run the worker locally:

```bash
npm run dev
```

This starts a local server at `http://localhost:8787`

### View Live Logs

Stream real-time logs from your deployed worker:

```bash
npm run tail
```

### Generate TypeScript Types

Generate Cloudflare Workers type definitions:

```bash
npm run cf-typegen
```

## 🔐 Security Best Practices

1. **Always set MCP_AUTH_TOKEN in production**
   - Generate a strong random token: `openssl rand -hex 32`
   - Never commit tokens to version control

2. **Rotate credentials regularly**
   ```bash
   npx wrangler secret put MCP_AUTH_TOKEN
   npx wrangler secret put JULES_API_KEY
   ```

3. **Monitor access logs**
   ```bash
   npm run tail
   ```

4. **Use HTTPS only** - Workers automatically provide HTTPS

5. **Limit CORS if needed** - Edit `src/worker.ts` to restrict origins

## 🧪 Testing the Deployment

### Test Health Endpoint

```bash
curl https://jules-mcp.<subdomain>.workers.dev/health
```

### Test MCP Endpoint (List Tools)

```bash
curl -X POST https://jules-mcp.<subdomain>.workers.dev/mcp \
  -H "Authorization: Bearer <your-token>" \
  -H "Content-Type: application/json" \
  -d '{
    "jsonrpc": "2.0",
    "method": "tools/list",
    "id": 1
  }'
```

### Test Authentication

Should return 401 Unauthorized:

```bash
curl -X POST https://jules-mcp.<subdomain>.workers.dev/mcp \
  -H "Content-Type: application/json" \
  -d '{"method": "tools/list"}'
```

## 📊 Available Tools

Once deployed, your MCP server provides these tools:

- `jules_list_sources` - List available Jules sources/repositories
- `jules_create_session` - Create a new coding session
- `jules_list_sessions` - List your active sessions
- `jules_approve_plan` - Approve a session's implementation plan
- `jules_send_message` - Send a message to an active session
- `jules_list_activities` - Get activities/logs from a session

## 🆘 Troubleshooting

### "Missing JULES_API_KEY" Error

Make sure you've set the secret:
```bash
npx wrangler secret put JULES_API_KEY
```

### 401 Unauthorized

Check that you're sending the correct auth token:
- Header: `Authorization: Bearer <token>`
- Or: `x-mcp-auth: <token>`

### Deployment Fails

1. Check you're logged in: `npx wrangler whoami`
2. Verify wrangler.toml syntax
3. Check for TypeScript errors: `npm run build`

### Check Worker Logs

```bash
npm run tail
```

## 🌐 Custom Domain (Optional)

To use a custom domain instead of `*.workers.dev`:

1. Add a route in `wrangler.toml`:
```toml
routes = [
  { pattern = "mcp.yourdomain.com", custom_domain = true }
]
```

2. Deploy:
```bash
npm run deploy
```

3. Update DNS as prompted by Cloudflare

## 📚 Additional Resources

- [Cloudflare Workers Documentation](https://developers.cloudflare.com/workers/)
- [Wrangler CLI Reference](https://developers.cloudflare.com/workers/wrangler/)
- [Model Context Protocol Specification](https://modelcontextprotocol.io/)
- [Jules API Documentation](https://ai.google.dev/api/caching)

## 🔄 Updating the Worker

After making code changes:

```bash
# Test locally first
npm run dev

# Deploy to production
npm run deploy
```

## 💰 Pricing

Cloudflare Workers free tier includes:
- 100,000 requests per day
- 10ms CPU time per request

For most MCP use cases, this is more than sufficient. See [Cloudflare Workers Pricing](https://developers.cloudflare.com/workers/platform/pricing/) for details.
