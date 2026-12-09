import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { ConventionsSummary } from '@devdigest/shared';
import { apiGet, ApiClientError } from '../client.js';

export const GetConventionsInput = z.object({
  repoId: z.string().min(1).describe('UUID of the repository'),
});

export function registerGetConventions(server: McpServer): void {
  server.registerTool(
    'get_conventions',
    {
      title: 'Get Conventions',
      description:
        'Read repository coding conventions derived from indexed symbols, file paths, and facts. Returns naming patterns, file structure, import patterns, test patterns, and error-handling patterns.',
      inputSchema: GetConventionsInput.shape,
      outputSchema: ConventionsSummary.shape,
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async (input) => {
      try {
        const result = await apiGet(
          `/repos/${input.repoId}/conventions-summary`,
          ConventionsSummary,
        );
        return {
          content: [{ type: 'text' as const, text: JSON.stringify(result) }],
          structuredContent: result,
        };
      } catch (err) {
        if (err instanceof ApiClientError) {
          return {
            isError: true,
            content: [{ type: 'text' as const, text: err.message }],
          };
        }
        return {
          isError: true,
          content: [{ type: 'text' as const, text: String(err) }],
        };
      }
    },
  );
}
