import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { BlastRadius } from '@devdigest/shared';
import { apiGet, ApiClientError } from '../client.js';

export const GetBlastRadiusInput = z.object({
  repoId: z.string().uuid().describe('UUID of the repository'),
  prNumber: z.number().int().positive().describe('Pull request number (e.g. 11)'),
});

const PrListItem = z.object({ id: z.string(), number: z.number() });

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
        // Resolve PR UUID from repo + number
        const pulls = await apiGet(`/repos/${input.repoId}/pulls`, z.array(PrListItem));
        const pr = pulls.find((p) => p.number === input.prNumber);
        if (!pr) {
          return {
            isError: true,
            content: [{ type: 'text' as const, text: `PR #${input.prNumber} not found in repo ${input.repoId}` }],
          };
        }

        const result = await apiGet(`/pulls/${pr.id}/blast`, BlastRadius);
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
