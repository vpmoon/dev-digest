import { describe, it, expect, vi, beforeEach } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { ApiClientError } from '../client.js';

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

const mockAgents = [
  {
    id: 'agent-1',
    name: 'General Reviewer',
    description: 'A general code reviewer',
    provider: 'anthropic' as const,
    model: 'claude-sonnet-4-6',
    system_prompt: 'Review code carefully.',
    output_schema: null,
    enabled: true,
    version: 1,
    strategy: 'single-pass' as const,
    ci_fail_on: 'critical' as const,
    repo_intel: true,
  },
];

type ToolHandler = (args: unknown) => Promise<{
  content?: Array<{ type: string; text: string }>;
  structuredContent?: { agents?: unknown[] };
  isError?: boolean;
}>;

function getToolHandler(server: McpServer, toolName: string): ToolHandler {
  const tools = (
    server as unknown as { _registeredTools: Record<string, { handler: ToolHandler }> }
  )._registeredTools;
  const tool = tools[toolName];
  if (!tool) throw new Error(`Tool '${toolName}' not registered`);
  return tool.handler;
}

describe('registerListAgents', () => {
  let server: McpServer;

  beforeEach(async () => {
    vi.resetAllMocks();
    server = new McpServer({ name: 'test', version: '0.0.0' });
    const { registerListAgents } = await import('./list-agents.js');
    registerListAgents(server);
  });

  it('(a) successful call returns structuredContent.agents array', async () => {
    vi.mocked(apiGet).mockResolvedValue(mockAgents);

    const handler = getToolHandler(server, 'list_agents');
    const result = await handler({});

    expect(result.structuredContent).toBeDefined();
    expect(result.structuredContent!.agents).toHaveLength(1);
    const agent = result.structuredContent!.agents![0] as Record<string, unknown>;
    expect(agent['id']).toBe('agent-1');
    expect(agent['name']).toBe('General Reviewer');
    expect(agent['enabled']).toBe(true);
    // internal fields must be stripped
    expect(agent['system_prompt']).toBeUndefined();
    expect(agent['output_schema']).toBeUndefined();
  });

  it('(b) ApiClientError returns { isError: true } with actionable message', async () => {
    vi.mocked(apiGet).mockRejectedValue(new ApiClientError('API down', 503));

    const handler = getToolHandler(server, 'list_agents');
    const result = await handler({});

    expect(result.isError).toBe(true);
    expect(result.content).toBeDefined();
    expect(result.content![0]!.type).toBe('text');
    expect(result.content![0]!.text).toContain('pnpm -C server dev');
  });
});
