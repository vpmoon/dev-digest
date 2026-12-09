/**
 * DevDigest MCP server entry point.
 *
 * ESM note: server/package.json has "type": "module". The @modelcontextprotocol/sdk
 * (v1.32.2) ships both ESM (dist/esm) and CJS (dist/cjs). Node resolves to the ESM
 * export via the package "exports" field — standard `import` syntax works without
 * any createRequire wrapper.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

import { registerListAgents } from './tools/list-agents.js';
import { registerRunAgentOnPr } from './tools/run-agent-on-pr.js';
import { registerGetFindings } from './tools/get-findings.js';
import { registerGetConventions } from './tools/get-conventions.js';
import { registerGetBlastRadius } from './tools/get-blast-radius.js';

const server = new McpServer({
  name: 'devdigest',
  version: process.env['npm_package_version'] ?? '0.0.0',
});

registerListAgents(server);
registerRunAgentOnPr(server);
registerGetFindings(server);
registerGetConventions(server);
registerGetBlastRadius(server);

process.on('uncaughtException', (err: Error) => {
  console.error('[mcp] uncaughtException:', err.message);
  process.exit(1);
});

const transport = new StdioServerTransport();
await server.connect(transport);
