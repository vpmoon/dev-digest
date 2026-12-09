import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { BlastRadius } from '@devdigest/shared';
import { apiGet, ApiClientError } from '../client.js';

export const GetBlastRadiusInput = z.object({
  pullId: z.string().min(1).describe('UUID of the pull request'),
});

export function registerGetBlastRadius(server: McpServer): void {
  server.registerTool(
    'get_blast_radius',
    {
      title: 'Get Blast Radius',
      description:
        'Estimate which parts of the codebase a pull request could affect. Returns changed symbols, downstream callers, and affected endpoints/crons.',
      inputSchema: GetBlastRadiusInput.shape,
      outputSchema: BlastRadius.shape,
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async (input) => {
      try {
        const result = await apiGet(`/pulls/${input.pullId}/blast`, BlastRadius);
        return {
          content: [{ type: 'text' as const, text: JSON.stringify(result) }],
          structuredContent: result,
        };
      } catch (err) {
        const message = err instanceof ApiClientError ? err.message : String(err);
        return {
          isError: true,
          content: [{ type: 'text' as const, text: message }],
        };
      }
    },
  );
}
