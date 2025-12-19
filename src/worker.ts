import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createMcpServer, createClient, type Env } from "./server.js";

/**
 * Verify authentication token from request headers
 */
function verifyAuth(request: Request, env: Env): boolean {
  // Check if auth is disabled
  if (env.AUTH_DISABLED === "true") {
    return true;
  }

  // Get expected token from environment
  const expectedToken = env.MCP_AUTH_TOKEN;
  if (!expectedToken) {
    // If no token is configured, auth is effectively disabled
    return true;
  }

  // Check Authorization header (Bearer token)
  const authHeader = request.headers.get("Authorization");
  if (authHeader) {
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (match && match[1] === expectedToken) {
      return true;
    }
  }

  // Check x-mcp-auth header
  const mcpAuthHeader = request.headers.get("x-mcp-auth");
  if (mcpAuthHeader === expectedToken) {
    return true;
  }

  return false;
}

/**
 * Create health check response
 */
function createHealthResponse(): Response {
  const health = {
    ok: true,
    service: "jules-mcp",
    version: "0.3.0",
    timestamp: new Date().toISOString(),
  };

  return new Response(JSON.stringify(health, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
    },
  });
}

/**
 * Create unauthorized response
 */
function createUnauthorizedResponse(): Response {
  return new Response(
    JSON.stringify({
      error: "Unauthorized",
      message: "Valid authentication token required. Provide via Authorization: Bearer <token> or x-mcp-auth: <token> header",
    }),
    {
      status: 401,
      headers: {
        "Content-Type": "application/json",
        "WWW-Authenticate": 'Bearer realm="MCP Server"',
      },
    }
  );
}

/**
 * Global server instance (created on first request)
 */
let globalTransport: StreamableHTTPServerTransport | null = null;

/**
 * Initialize the MCP server and transport
 */
function initializeServer(env: Env): StreamableHTTPServerTransport {
  if (!globalTransport) {
    const client = createClient(env);
    const server = createMcpServer(client);

    globalTransport = new StreamableHTTPServerTransport({
      enableJsonResponse: true,
      sessionIdGenerator: undefined, // Stateless mode for better compatibility
    });

    // Connect server to transport (async operation, but we handle it in fetch)
    server.connect(globalTransport).catch((error) => {
      console.error("Failed to connect server to transport:", error);
      globalTransport = null;
    });
  }

  return globalTransport;
}

/**
 * Cloudflare Workers fetch handler
 */
export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    // Handle CORS preflight
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, Authorization, x-mcp-auth, Accept",
          "Access-Control-Max-Age": "86400",
        },
      });
    }

    // Health check endpoint
    if (url.pathname === "/health") {
      return createHealthResponse();
    }

    // MCP endpoint - requires authentication
    if (url.pathname === "/mcp" || url.pathname === "/") {
      // Verify authentication
      if (!verifyAuth(request, env)) {
        return createUnauthorizedResponse();
      }

      try {
        // Initialize server (lazy initialization)
        const transport = initializeServer(env);

        // Get request body
        let body: any = null;
        if (request.method === "POST") {
          const contentType = request.headers.get("content-type") || "";
          if (contentType.includes("application/json")) {
            body = await request.json();
          }
        }

        // Create a simplified request object that matches what the transport expects
        const transportRequest = {
          method: request.method,
          headers: Object.fromEntries(request.headers.entries()),
          url: request.url,
        };

        // Create a response writer that builds a Response object
        let responseStatus = 200;
        const responseHeaders = new Headers();
        const chunks: Uint8Array[] = [];

        const transportResponse = {
          status(code: number) {
            responseStatus = code;
            return this;
          },
          setHeader(name: string, value: string | string[]) {
            if (Array.isArray(value)) {
              value.forEach(v => responseHeaders.append(name, v));
            } else {
              responseHeaders.set(name, value);
            }
            return this;
          },
          write(chunk: string | Uint8Array) {
            if (typeof chunk === "string") {
              chunks.push(new TextEncoder().encode(chunk));
            } else {
              chunks.push(chunk);
            }
            return true;
          },
          end(chunk?: string | Uint8Array) {
            if (chunk) {
              this.write(chunk);
            }
          },
        };

        // Handle the request through the transport
        await transport.handleRequest(transportRequest as any, transportResponse as any, body);

        // Add CORS headers
        responseHeaders.set("Access-Control-Allow-Origin", "*");
        responseHeaders.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
        responseHeaders.set("Access-Control-Allow-Headers", "Content-Type, Authorization, x-mcp-auth, Accept");

        // Combine all chunks into a single response
        const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
        const combined = new Uint8Array(totalLength);
        let offset = 0;
        for (const chunk of chunks) {
          combined.set(chunk, offset);
          offset += chunk.length;
        }

        return new Response(combined, {
          status: responseStatus,
          headers: responseHeaders,
        });
      } catch (error) {
        console.error("MCP handler error:", error);
        return new Response(
          JSON.stringify({
            error: "Internal Server Error",
            message: error instanceof Error ? error.message : String(error),
          }),
          {
            status: 500,
            headers: {
              "Content-Type": "application/json",
              "Access-Control-Allow-Origin": "*",
            },
          }
        );
      }
    }

    // 404 for unknown paths
    return new Response(
      JSON.stringify({
        error: "Not Found",
        message: "Available endpoints: /mcp, /health",
      }),
      {
        status: 404,
        headers: {
          "Content-Type": "application/json",
        },
      }
    );
  },
};
