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

import { apiPost } from '../client.js';

type ToolResult = {
  content?: Array<{ type: string; text: string }>;
  structuredContent?: Record<string, unknown>;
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

const mockReviewResponse = {
  pr_id: 'pr-uuid-1',
  runs: [{ run_id: 'run-1', agent_id: 'agent-1', agent_name: 'General Reviewer' }],
  reviews: [{ id: 'rev-1', verdict: 'approve', findings: [] }],
};

describe('registerRunAgentOnPr', () => {
  let server: McpServer;

  beforeEach(async () => {
    vi.resetAllMocks();
    server = new McpServer({ name: 'test', version: '0.0.0' });
    const { registerRunAgentOnPr } = await import('./run-agent-on-pr.js');
    registerRunAgentOnPr(server);
  });

  it('(a) success returns structuredContent with pr_id and runs', async () => {
    vi.mocked(apiPost).mockResolvedValue(mockReviewResponse);

    const handler = getToolHandler(server, 'run_agent_on_pr');
    const result = await handler({ pullId: 'pr-uuid-1', agentId: 'agent-1' });

    expect(result.structuredContent).toBeDefined();
    expect(result.structuredContent!['pr_id']).toBe('pr-uuid-1');
    expect(result.structuredContent!['runs']).toHaveLength(1);
    expect(result.isError).toBeUndefined();
  });

  it('(b) ApiClientError returns { isError: true }', async () => {
    vi.mocked(apiPost).mockRejectedValue(new ApiClientError('Connection refused', 503));

    const handler = getToolHandler(server, 'run_agent_on_pr');
    const result = await handler({ pullId: 'pr-uuid-1', agentId: 'agent-1' });

    expect(result.isError).toBe(true);
    expect(result.content![0]!.text).toContain('Connection refused');
  });

  it('(c) timeout error message mentions get_findings', async () => {
    vi.mocked(apiPost).mockRejectedValue(
      new ApiClientError(
        'Review timed out after 120s — the run may still be completing in the background. Use get_findings to check results.',
      ),
    );

    const handler = getToolHandler(server, 'run_agent_on_pr');
    const result = await handler({ pullId: 'pr-uuid-1', agentId: 'agent-1' });

    expect(result.isError).toBe(true);
    expect(result.content![0]!.text).toContain('get_findings');
  });
});
