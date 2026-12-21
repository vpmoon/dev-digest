import { describe, it, expect, vi, beforeEach } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { ApiClientError } from '../client.js';
import type { BlastRadius } from '@devdigest/shared';

vi.mock('../client.js', () => ({
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  ApiClientError: class ApiClientError extends Error {
    constructor(message: string, public statusCode?: number) {
      super(message);
      this.name = 'ApiClientError';
    }
  },
}));

import { apiGet } from '../client.js';

const mockBlastRadius: BlastRadius = {
  changed_symbols: [{ name: 'doWork', file: 'src/work.ts', kind: 'function' }],
  downstream: [
    {
      symbol: 'doWork',
      callers: [{ name: 'callerFn', file: 'src/caller.ts', line: 10 }],
      endpoints_affected: ['GET /api/work'],
      crons_affected: [],
    },
  ],
  summary: '1 symbols · 1 callers · 1 endpoints · 0 crons',
};

type ToolResult = {
  content?: Array<{ type: string; text: string }>;
  structuredContent?: unknown;
  isError?: boolean;
};
type ToolHandler = (args: unknown) => Promise<ToolResult>;

function getToolHandler(server: McpServer, toolName: string): ToolHandler {
  const tools = (
    server as unknown as { _registeredTools: Record<string, { handler: ToolHandler }> }
  )._registeredTools;
  const tool = tools[toolName];
  if (!tool) throw new Error(`Tool '${toolName}' not registered`);
  return tool.handler;
}

describe('registerGetBlastRadius', () => {
  let server: McpServer;

  beforeEach(async () => {
    vi.resetAllMocks();
    server = new McpServer({ name: 'test', version: '0.0.0' });
    const { registerGetBlastRadius } = await import('./get-blast-radius.js');
    registerGetBlastRadius(server);
  });

  it('(a) successful call returns structuredContent matching BlastRadius; no stub field', async () => {
    vi.mocked(apiGet).mockResolvedValue(mockBlastRadius);

    const handler = getToolHandler(server, 'get_blast_radius');
    const result = await handler({ pullId: 'pr-uuid-1' });

    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toBeDefined();

    const sc = result.structuredContent as Record<string, unknown>;

    // Must NOT have stub field
    expect(sc['stub']).toBeUndefined();

    // Must have BlastRadius shape
    expect(sc['changed_symbols']).toBeDefined();
    expect(sc['downstream']).toBeDefined();
    expect(typeof sc['summary']).toBe('string');
    expect(Array.isArray(sc['changed_symbols'])).toBe(true);
    expect(Array.isArray(sc['downstream'])).toBe(true);

    // content must be JSON-encoded result
    expect(result.content).toBeDefined();
    expect(result.content![0]!.type).toBe('text');
    const parsed = JSON.parse(result.content![0]!.text) as Record<string, unknown>;
    expect(parsed['summary']).toBe('1 symbols · 1 callers · 1 endpoints · 0 crons');
  });

  it('(b) ApiClientError returns { isError: true } with error message', async () => {
    vi.mocked(apiGet).mockRejectedValue(new ApiClientError('Pull request not found', 404));

    const handler = getToolHandler(server, 'get_blast_radius');
    const result = await handler({ pullId: 'unknown-pr' });

    expect(result.isError).toBe(true);
    expect(result.content).toBeDefined();
    expect(result.content![0]!.type).toBe('text');
    expect(result.content![0]!.text).toContain('Pull request not found');
    expect(result.structuredContent).toBeUndefined();
  });
});
