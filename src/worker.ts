import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createMcpServer, createClient, type Env } from "./server.js";
import {
  logMcpRequest,
  logMcpResponse,
  logJulesAction,
  logJulesSession,
  logJulesMessage,
  logJulesActivities,
  updateAnalytics,
  getCurrentDate,
} from "./db/logger.js";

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
 * Extract tool information from MCP request body
 */
function extractToolInfo(body: any): {
  mcpMethod?: string;
  toolName?: string;
  parameters?: any;
} {
  if (!body) return {};

  const mcpMethod = body.method || body.jsonrpc ? `${body.method || "unknown"}` : undefined;

  // Extract tool name and parameters for tool calls
  let toolName: string | undefined;
  let parameters: any;

  if (body.method === "tools/call" && body.params) {
    toolName = body.params.name;
    parameters = body.params.arguments;
  } else if (body.params) {
    parameters = body.params;
  }

  return { mcpMethod, toolName, parameters };
}

/**
 * Log Jules-specific actions based on tool calls
 */
async function logToolAction(
  env: Env,
  requestId: string,
  toolName: string,
  parameters: any,
  result: any,
  success: boolean,
  error?: string
): Promise<void> {
  if (!env.DB) return;

  try {
    // Log the action
    await logJulesAction(env.DB, {
      mcpRequestId: requestId,
      actionType: toolName,
      actionData: parameters,
      result: result,
      success: success,
      errorMessage: error,
    });

    // Handle specific tool types
    switch (toolName) {
      case "jules_create_session":
        if (success && result?.content?.[0]?.text) {
          try {
            const sessionData = JSON.parse(result.content[0].text);
            const sessionId = sessionData.name || sessionData.id;

            if (sessionId) {
              await logJulesSession(env.DB, {
                sessionId: sessionId,
                source: parameters.source,
                title: parameters.title,
                startingBranch: parameters.startingBranch,
                requirePlanApproval: parameters.requirePlanApproval,
                status: "active",
              });

              // Log the initial prompt as a message to Jules
              await logJulesMessage(env.DB, {
                sessionId: sessionId,
                mcpRequestId: requestId,
                direction: "to_jules",
                messageType: "prompt",
                content: parameters.prompt,
              });
            }
          } catch (e) {
            // Parsing error, skip session-specific logging
          }
        }
        break;

      case "jules_send_message":
        if (parameters.sessionId && parameters.prompt) {
          await logJulesMessage(env.DB, {
            sessionId: parameters.sessionId,
            mcpRequestId: requestId,
            direction: "to_jules",
            messageType: "message",
            content: parameters.prompt,
          });
        }
        break;

      case "jules_list_activities":
        if (success && result?.content?.[0]?.text) {
          try {
            const activitiesData = JSON.parse(result.content[0].text);
            if (activitiesData.activities && Array.isArray(activitiesData.activities)) {
              await logJulesActivities(env.DB, {
                sessionId: parameters.sessionId,
                activities: activitiesData.activities.map((a: any) => ({
                  activityId: a.name || a.id,
                  activityType: a.type,
                  content: JSON.stringify(a),
                  status: a.status,
                })),
              });
            }
          } catch (e) {
            // Parsing error, skip activities logging
          }
        }
        break;

      case "jules_approve_plan":
        if (parameters.sessionId) {
          await logJulesMessage(env.DB, {
            sessionId: parameters.sessionId,
            mcpRequestId: requestId,
            direction: "to_jules",
            messageType: "plan_approval",
            content: "Plan approved",
          });
        }
        break;
    }

    // Update analytics
    await updateAnalytics(env.DB, {
      metricType: "tool_usage",
      metricDate: getCurrentDate(),
      value: 1,
      metadata: { toolName },
    });
  } catch (error) {
    console.error("Failed to log tool action:", error);
  }
}

/**
 * Cloudflare Workers fetch handler
 */
export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const startTime = Date.now();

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
      // Update analytics for health checks
      if (env.DB) {
        ctx.waitUntil(
          updateAnalytics(env.DB, {
            metricType: "health_checks",
            metricDate: getCurrentDate(),
            value: 1,
          })
        );
      }
      return createHealthResponse();
    }

    // MCP endpoint - requires authentication
    if (url.pathname === "/mcp" || url.pathname === "/") {
      // Verify authentication
      const authValid = verifyAuth(request, env);

      // Log request (do this regardless of auth success for security monitoring)
      let requestId: string | null = null;
      let body: any = null;
      let toolInfo: { mcpMethod?: string; toolName?: string; parameters?: any } = {};

      try {
        // Get request body
        if (request.method === "POST") {
          const contentType = request.headers.get("content-type") || "";
          if (contentType.includes("application/json")) {
            body = await request.json();
            toolInfo = extractToolInfo(body);
          }
        }

        // Log the request
        requestId = await logMcpRequest(env.DB, {
          method: request.method,
          path: url.pathname,
          mcpMethod: toolInfo.mcpMethod,
          toolName: toolInfo.toolName,
          parameters: toolInfo.parameters,
          authValid: authValid,
          ipAddress: request.headers.get("cf-connecting-ip") || undefined,
          userAgent: request.headers.get("user-agent") || undefined,
        });

        // Update analytics for requests
        if (env.DB) {
          ctx.waitUntil(
            updateAnalytics(env.DB, {
              metricType: "total_requests",
              metricDate: getCurrentDate(),
              value: 1,
            })
          );
        }
      } catch (error) {
        console.error("Error processing request:", error);
      }

      // Check auth after logging
      if (!authValid) {
        const durationMs = Date.now() - startTime;

        // Log failed auth response
        if (requestId && env.DB) {
          ctx.waitUntil(
            logMcpResponse(env.DB, {
              requestId: requestId,
              statusCode: 401,
              success: false,
              errorMessage: "Unauthorized",
              durationMs,
            })
          );
        }

        return createUnauthorizedResponse();
      }

      try {
        // Initialize server (lazy initialization)
        const transport = initializeServer(env);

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

        const durationMs = Date.now() - startTime;
        const responseText = new TextDecoder().decode(combined);
        let responseData: any;
        try {
          responseData = JSON.parse(responseText);
        } catch {
          responseData = responseText;
        }

        // Log successful response
        if (requestId && env.DB) {
          ctx.waitUntil(
            logMcpResponse(env.DB, {
              requestId: requestId,
              statusCode: responseStatus,
              success: responseStatus >= 200 && responseStatus < 300,
              responseData: responseData,
              durationMs,
            })
          );

          // Log tool-specific actions
          if (toolInfo.toolName && requestId) {
            ctx.waitUntil(
              logToolAction(
                env,
                requestId,
                toolInfo.toolName,
                toolInfo.parameters,
                responseData,
                responseStatus >= 200 && responseStatus < 300,
                responseStatus >= 400 ? `HTTP ${responseStatus}` : undefined
              )
            );
          }
        }

        return new Response(combined, {
          status: responseStatus,
          headers: responseHeaders,
        });
      } catch (error) {
        console.error("MCP handler error:", error);
        const durationMs = Date.now() - startTime;
        const errorMessage = error instanceof Error ? error.message : String(error);

        // Log error response
        if (requestId && env.DB) {
          ctx.waitUntil(
            logMcpResponse(env.DB, {
              requestId: requestId,
              statusCode: 500,
              success: false,
              errorMessage: errorMessage,
              durationMs,
            })
          );

          // Log tool action failure
          if (toolInfo.toolName) {
            ctx.waitUntil(
              logToolAction(
                env,
                requestId,
                toolInfo.toolName,
                toolInfo.parameters,
                null,
                false,
                errorMessage
              )
            );
          }
        }

        return new Response(
          JSON.stringify({
            error: "Internal Server Error",
            message: errorMessage,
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
