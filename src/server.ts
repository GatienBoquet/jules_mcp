import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ZodError } from "zod";
import { JulesClient } from "./client/jules-client.js";
import { tools } from "./tools/index.js";
import { resources } from "./resources/index.js";
import type { D1Database } from "./db/logger.js";

export interface Env {
  JULES_API_KEY: string;
  MCP_AUTH_TOKEN?: string;
  AUTH_DISABLED?: string;
  DB?: D1Database;
}

/**
 * Create a Jules API client from environment variables
 */
export function createClient(env: Env): JulesClient {
  const apiKey = env.JULES_API_KEY;
  if (!apiKey) {
    throw new Error("Missing JULES_API_KEY environment variable");
  }
  return new JulesClient({ apiKey });
}

/**
 * Create and configure the MCP server with all tools and resources
 */
export function createMcpServer(client: JulesClient): McpServer {
  const server = new McpServer({ name: "jules-mcp", version: "0.3.0" });

  // Register all tools
  for (const tool of tools) {
    server.tool(tool.name, tool.description, tool.schema, async (params: any) => {
      try {
        const result = await tool.handler(params, client);
        return result;
      } catch (error) {
        // Handle Zod validation errors with user-friendly messages
        if (error instanceof ZodError) {
          const errorMessages = error.errors.map((err) => {
            const path = err.path.join(".");
            return `  - ${path ? `${path}: ` : ""}${err.message}`;
          });

          const formattedError = [
            `❌ Validation Error in ${tool.name}:`,
            "",
            ...errorMessages,
            "",
            "Please check your input parameters and try again.",
          ].join("\n");

          return {
            content: [{ type: "text", text: formattedError }],
            isError: true,
          };
        }

        // Re-throw other errors to be handled by the MCP framework
        throw error;
      }
    });
  }

  // Register all resources
  for (const resource of resources) {
    server.resource(resource.name, resource.uri, async (uri) => {
      return await resource.handler(uri, client);
    });
  }

  return server;
}
