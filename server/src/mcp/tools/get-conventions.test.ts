import { describe, it, expect, beforeEach } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

type ToolResult = {
  content?: Array<{ type: string; text: string }>;
  structuredContent?: { stub?: boolean; message?: string };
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
    server = new McpServer({ name: 'test', version: '0.0.0' });
    const { registerGetConventions } = await import('./get-conventions.js');
    registerGetConventions(server);
  });

  it('returns structuredContent.stub === true and no isError', async () => {
    const handler = getToolHandler(server, 'get_conventions');
    const result = await handler({ repoId: 'repo-1' });

    expect(result.structuredContent!.stub).toBe(true);
    expect(result.structuredContent!.message).toBeTruthy();
    expect(result.isError).toBeUndefined();
  });
});
