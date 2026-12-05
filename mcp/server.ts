#!/usr/bin/env node
/**
 * AgroSentinel MCP Server
 * Server Name: agrosentinel-mcp-server
 * Transports: stdio (CLI / Claude Desktop / Cursor) & Streamable HTTP (Next.js API route)
 * Specification: Model Context Protocol (MCP) 2024-11-05
 */

import * as readline from 'readline';
import type { JsonRpcRequest, JsonRpcResponse } from './types';
import { ALL_MCP_TOOLS, executeTool } from './tools';
import { ALL_MCP_RESOURCES, readResource } from './resources';
import { ALL_MCP_PROMPTS, getPrompt } from './prompts';

export const SERVER_METADATA = {
  name: 'agrosentinel-mcp-server',
  version: '1.0.0',
  description:
    'AgroSentinel Agro-Environmental Diagnostic & Plume Dispersion MCP Server for Bangladesh Agricultural Resilience',
  capabilities: {
    tools: { listChanged: false },
    resources: { subscribe: false, listChanged: false },
    prompts: { listChanged: false },
  },
};

/**
 * Dispatches a single JSON-RPC request and returns the response object.
 */
export async function handleJsonRpcMessage(request: JsonRpcRequest): Promise<JsonRpcResponse | null> {
  const { id = null, method, params = {} } = request;

  // Notifications have no id and expect no response
  const isNotification = request.id === undefined;

  try {
    switch (method) {
      case 'initialize': {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: '2024-11-05',
            serverInfo: {
              name: SERVER_METADATA.name,
              version: SERVER_METADATA.version,
            },
            capabilities: SERVER_METADATA.capabilities,
          },
        };
      }

      case 'notifications/initialized': {
        // Client ack, no response needed for notifications
        return null;
      }

      case 'ping': {
        return {
          jsonrpc: '2.0',
          id,
          result: {},
        };
      }

      case 'tools/list': {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            tools: ALL_MCP_TOOLS,
          },
        };
      }

      case 'tools/call': {
        const toolName = String(params.name || '');
        const args = (params.arguments || {}) as Record<string, unknown>;
        const toolResult = await executeTool(toolName, args);
        return {
          jsonrpc: '2.0',
          id,
          result: toolResult,
        };
      }

      case 'resources/list': {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            resources: ALL_MCP_RESOURCES,
          },
        };
      }

      case 'resources/read': {
        const uri = String(params.uri || '');
        const res = await readResource(uri);
        return {
          jsonrpc: '2.0',
          id,
          result: res,
        };
      }

      case 'prompts/list': {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            prompts: ALL_MCP_PROMPTS,
          },
        };
      }

      case 'prompts/get': {
        const promptName = String(params.name || '');
        const args = (params.arguments || {}) as Record<string, unknown>;
        const promptRes = await getPrompt(promptName, args);
        return {
          jsonrpc: '2.0',
          id,
          result: promptRes,
        };
      }

      default: {
        if (isNotification) return null;
        return {
          jsonrpc: '2.0',
          id,
          error: {
            code: -32601,
            message: `Method not found: ${method}`,
          },
        };
      }
    }
  } catch (err: unknown) {
    if (isNotification) return null;
    return {
      jsonrpc: '2.0',
      id,
      error: {
        code: -32603,
        message: err instanceof Error ? err.message : 'Internal MCP server error',
      },
    };
  }
}

/**
 * Runs the MCP server in standard stdio mode.
 * All JSON-RPC responses are written to stdout.
 * All diagnostic logs are sent to stderr so stdout remains 100% protocol clean.
 */
export function runStdioServer() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: false,
  });

  process.stderr.write(`[MCP] ${SERVER_METADATA.name} v${SERVER_METADATA.version} listening on stdio...\n`);

  rl.on('line', async (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    try {
      const request = JSON.parse(trimmed) as JsonRpcRequest;
      const response = await handleJsonRpcMessage(request);
      if (response) {
        process.stdout.write(JSON.stringify(response) + '\n');
      }
    } catch (parseError) {
      process.stdout.write(
        JSON.stringify({
          jsonrpc: '2.0',
          id: null,
          error: {
            code: -32700,
            message: 'Parse error: invalid JSON received',
            data: String(parseError),
          },
        }) + '\n'
      );
    }
  });

  rl.on('close', () => {
    process.stderr.write('[MCP] Stdio channel closed. Server shutting down.\n');
    process.exit(0);
  });
}

// Auto-start when executed as the main process
const isDirectlyExecuted =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  (process.argv[1].endsWith('server.ts') || process.argv[1].endsWith('server.js') || process.argv[1].endsWith('server.cjs'));

if (isDirectlyExecuted) {
  runStdioServer();
}
