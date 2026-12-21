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

type ToolResult = {
  content?: Array<{ type: string; text: string }>;
  structuredContent?: { findings?: unknown[] };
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

const mockReviews = [
  {
    id: 'rev-1',
    pr_id: 'pr-uuid-1',
    agent_id: 'agent-1',
    run_id: 'run-1',
    agent_name: 'General Reviewer',
    kind: 'review' as const,
    verdict: 'request_changes' as const,
    summary: 'Some issues found',
    score: 70,
    model: 'claude-sonnet',
    grounding: null,
    created_at: '2024-01-01T00:00:00Z',
    findings: [
      {
        id: 'f-1',
        review_id: 'rev-1',
        severity: 'CRITICAL' as const,
        category: 'bug' as const,
        title: 'Null pointer dereference',
        file: 'src/server.ts',
        start_line: 42,
        end_line: 42,
        rationale: 'The variable may be null here.',
        suggestion: 'Add a null check.',
        confidence: 0.9,
        kind: 'finding' as const,
        accepted_at: null,
        dismissed_at: null,
      },
    ],
  },
];

describe('registerGetFindings', () => {
  let server: McpServer;

  beforeEach(async () => {
    vi.resetAllMocks();
    server = new McpServer({ name: 'test', version: '0.0.0' });
    const { registerGetFindings } = await import('./get-findings.js');
    registerGetFindings(server);
  });

  it('(a) returns structuredContent.findings from review records', async () => {
    vi.mocked(apiGet).mockResolvedValue(mockReviews);

    const handler = getToolHandler(server, 'get_findings');
    const result = await handler({ pullId: 'pr-uuid-1' });

    expect(result.structuredContent).toBeDefined();
    expect(result.structuredContent!.findings).toHaveLength(1);
    const finding = result.structuredContent!.findings![0] as Record<string, unknown>;
    expect(finding['id']).toBe('f-1');
    expect(finding['severity']).toBe('CRITICAL');
    expect(finding['title']).toBe('Null pointer dereference');
    expect(result.isError).toBeUndefined();
  });

  it('(b) empty array returns { isError: true } with run_agent_on_pr hint', async () => {
    vi.mocked(apiGet).mockResolvedValue([]);

    const handler = getToolHandler(server, 'get_findings');
    const result = await handler({ pullId: 'pr-uuid-1' });

    expect(result.isError).toBe(true);
    expect(result.content![0]!.text).toContain('run_agent_on_pr');
  });

  it('(c) ApiClientError returns { isError: true }', async () => {
    vi.mocked(apiGet).mockRejectedValue(new ApiClientError('Not found', 404));

    const handler = getToolHandler(server, 'get_findings');
    const result = await handler({ pullId: 'pr-uuid-1' });

    expect(result.isError).toBe(true);
    expect(result.content![0]!.text).toContain('Not found');
  });
});
