import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Agent } from '@devdigest/shared';
import { apiGet, ApiClientError } from '../client.js';

export const ListAgentsInput = z.object({});

const ListAgentsOutputSchema = z.object({
  agents: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      description: z.string(),
      provider: z.string(),
      model: z.string(),
      enabled: z.boolean(),
    }),
  ),
});

export function registerListAgents(server: McpServer): void {
  server.registerTool(
    'list_agents',
    {
      title: 'List Agents',
      description:
        'List all configured reviewer agents. Call when you need agent IDs or names before running a review.',
      inputSchema: ListAgentsInput.shape,
      outputSchema: ListAgentsOutputSchema.shape,
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const agents = await apiGet('/agents', z.array(Agent));
        const mapped = agents.map((a) => ({
          id: a.id,
          name: a.name,
          description: a.description,
          provider: a.provider,
          model: a.model,
          enabled: a.enabled,
        }));
        return {
          content: [{ type: 'text' as const, text: JSON.stringify(mapped) }],
          structuredContent: { agents: mapped },
        };
      } catch (err) {
        const message =
          err instanceof ApiClientError
            ? `Cannot reach DevDigest API — is the server running? (pnpm -C server dev): ${err.message}`
            : String(err);
        return {
          isError: true,
          content: [{ type: 'text' as const, text: message }],
        };
      }
    },
  );
}
