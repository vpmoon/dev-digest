/**
 * B1 smoke test: verify @modelcontextprotocol/sdk is importable and
 * McpServer is a constructor function.
 *
 * SDK ships ESM (dist/esm) and CJS (dist/cjs). Since server/package.json
 * has "type": "module", Node resolves to the ESM export — standard `import`
 * syntax works without any createRequire wrapper.
 *
 * B7 extension: assert all five tool names are registered when register*
 * functions are called on the server.
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { describe, it, expect } from 'vitest';
import { registerListAgents } from './tools/list-agents.js';
import { registerRunAgentOnPr } from './tools/run-agent-on-pr.js';
import { registerGetFindings } from './tools/get-findings.js';
import { registerGetConventions } from './tools/get-conventions.js';
import { registerGetBlastRadius } from './tools/get-blast-radius.js';

describe('McpServer (SDK smoke import)', () => {
  it('is a constructor function', () => {
    expect(typeof McpServer).toBe('function');
  });
});

describe('MCP tool registration (B7)', () => {
  it('all five tool names are registered', () => {
    const server = new McpServer({ name: 'devdigest', version: '0.0.0' });

    registerListAgents(server);
    registerRunAgentOnPr(server);
    registerGetFindings(server);
    registerGetConventions(server);
    registerGetBlastRadius(server);

    const tools = (
      server as unknown as { _registeredTools: Record<string, unknown> }
    )._registeredTools;

    const toolNames = Object.keys(tools);
    expect(toolNames).toContain('list_agents');
    expect(toolNames).toContain('run_agent_on_pr');
    expect(toolNames).toContain('get_findings');
    expect(toolNames).toContain('get_conventions');
    expect(toolNames).toContain('get_blast_radius');
    expect(toolNames).toHaveLength(5);
  });
});
