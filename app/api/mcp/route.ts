import { NextRequest, NextResponse } from 'next/server';
import { handleJsonRpcMessage, SERVER_METADATA } from '@/mcp/server';
import { ALL_MCP_TOOLS } from '@/mcp/tools';
import { ALL_MCP_RESOURCES } from '@/mcp/resources';
import { ALL_MCP_PROMPTS } from '@/mcp/prompts';
import type { JsonRpcRequest } from '@/mcp/types';

/**
 * AgroSentinel MCP Streamable HTTP / JSON-RPC 2.0 Endpoint
 * Route: /api/mcp
 *
 * Implements the Model Context Protocol (MCP) Streamable HTTP transport.
 * Allows remote AI agents, IDEs, and microservices to discover and invoke tools,
 * read environmental resources, and load prompt templates over standard HTTP.
 */

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const action = url.searchParams.get('action');

  if (action === 'tools') {
    return NextResponse.json({
      server: SERVER_METADATA.name,
      version: SERVER_METADATA.version,
      tools: ALL_MCP_TOOLS,
    });
  }

  if (action === 'resources') {
    return NextResponse.json({
      server: SERVER_METADATA.name,
      resources: ALL_MCP_RESOURCES,
    });
  }

  if (action === 'prompts') {
    return NextResponse.json({
      server: SERVER_METADATA.name,
      prompts: ALL_MCP_PROMPTS,
    });
  }

  // Default server discovery manifest
  return NextResponse.json({
    status: 'ONLINE',
    protocol: 'model-context-protocol',
    protocol_version: '2024-11-05',
    transport: 'Streamable HTTP & stdio',
    server_info: {
      name: SERVER_METADATA.name,
      version: SERVER_METADATA.version,
      description: SERVER_METADATA.description,
    },
    capabilities: {
      tools_count: ALL_MCP_TOOLS.length,
      resources_count: ALL_MCP_RESOURCES.length,
      prompts_count: ALL_MCP_PROMPTS.length,
    },
    endpoints: {
      jsonrpc_post: '/api/mcp',
      tools_list: '/api/mcp?action=tools',
      resources_list: '/api/mcp?action=resources',
      prompts_list: '/api/mcp?action=prompts',
    },
  });
}

/**
 * Tool calls require `Authorization: Bearer <MCP_API_KEY>`. If MCP_API_KEY is
 * not set, tool calls are refused (deny by default). Discovery (GET) stays open.
 */
function isAuthorized(req: NextRequest): boolean {
  const expected = process.env.MCP_API_KEY;
  if (!expected) return false;
  const header = req.headers.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (token.length !== expected.length) return false;
  // constant-time compare
  let diff = 0;
  for (let i = 0; i < token.length; i++) diff |= token.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

export async function POST(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json(
      { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Unauthorized: Bearer MCP_API_KEY required' } },
      { status: 401 }
    );
  }
  try {
    const body = (await req.json()) as JsonRpcRequest | JsonRpcRequest[];

    // Handle batch JSON-RPC requests
    if (Array.isArray(body)) {
      const responses = await Promise.all(
        body.map((singleReq) => handleJsonRpcMessage(singleReq))
      );
      const nonNull = responses.filter((r) => r !== null);
      return NextResponse.json(nonNull);
    }

    // Handle single JSON-RPC request
    const response = await handleJsonRpcMessage(body);
    if (!response) {
      // 202 Accepted for notification
      return new NextResponse(null, { status: 202 });
    }

    return NextResponse.json(response);
  } catch (error: unknown) {
    return NextResponse.json(
      {
        jsonrpc: '2.0',
        id: null,
        error: {
          code: -32700,
          message: 'Parse error: malformed JSON-RPC 2.0 payload',
          data: error instanceof Error ? error.message : String(error),
        },
      },
      { status: 400 }
    );
  }
}
