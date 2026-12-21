import { describe, it, expect, vi, beforeEach } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { ApiClientError } from '../client.js';
import type { ConventionsSummary } from '@devdigest/shared';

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

const REPO_ID = '00000000-0000-0000-0000-000000000001';

const mockSummary: ConventionsSummary = {
  repoId: REPO_ID,
  namingPatterns: ['React hooks use camelCase (useXxx): 5 found'],
  fileStructurePatterns: ['index.ts barrel files: 3 found'],
  importPatterns: ['TypeScript file distribution: 10 .ts files, 2 .tsx files'],
  testFilePatterns: ['.test.ts files: 4 found'],
  errorHandlingPatterns: ['Exported error classes (*Error / *Exception): 2 found'],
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

describe('registerGetConventions', () => {
  let server: McpServer;

  beforeEach(async () => {
    vi.resetAllMocks();
    server = new McpServer({ name: 'test', version: '0.0.0' });
    const { registerGetConventions } = await import('./get-conventions.js');
    registerGetConventions(server);
  });

  it('(a) successful call returns structuredContent matching ConventionsSummary; isError is absent', async () => {
    vi.mocked(apiGet).mockResolvedValue(mockSummary);

    const handler = getToolHandler(server, 'get_conventions');
    const result = await handler({ repoId: REPO_ID });

    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toBeDefined();

    const sc = result.structuredContent as ConventionsSummary;

    // Must have ConventionsSummary shape (no stub field).
    expect((sc as unknown as Record<string, unknown>)['stub']).toBeUndefined();
    expect(sc.repoId).toBe(REPO_ID);
    expect(Array.isArray(sc.namingPatterns)).toBe(true);
    expect(Array.isArray(sc.fileStructurePatterns)).toBe(true);
    expect(Array.isArray(sc.importPatterns)).toBe(true);
    expect(Array.isArray(sc.testFilePatterns)).toBe(true);
    expect(Array.isArray(sc.errorHandlingPatterns)).toBe(true);

    // content must be JSON-encoded result.
    expect(result.content).toBeDefined();
    expect(result.content![0]!.type).toBe('text');
    const parsed = JSON.parse(result.content![0]!.text) as ConventionsSummary;
    expect(parsed.repoId).toBe(REPO_ID);
  });

  it('(b) ApiClientError returns { isError: true } with the error message in content', async () => {
    vi.mocked(apiGet).mockRejectedValue(new ApiClientError('Repo not found', 404));

    const handler = getToolHandler(server, 'get_conventions');
    const result = await handler({ repoId: REPO_ID });

    expect(result.isError).toBe(true);
    expect(result.content).toBeDefined();
    expect(result.content![0]!.type).toBe('text');
    expect(result.content![0]!.text).toContain('Repo not found');
    expect(result.structuredContent).toBeUndefined();
  });
});
