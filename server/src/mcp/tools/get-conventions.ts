import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

export const GetConventionsInput = z.object({
  repoId: z.string().min(1).describe('UUID of the repository'),
});

const GetConventionsOutputSchema = z.object({
  stub: z.literal(true),
  message: z.string(),
});

export function registerGetConventions(server: McpServer): void {
  server.registerTool(
    'get_conventions',
    {
      title: 'Get Conventions',
      description: 'Read repository coding conventions. Not yet implemented — returns a stub.',
      inputSchema: GetConventionsInput.shape,
      outputSchema: GetConventionsOutputSchema.shape,
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async () => {
      const result = {
        stub: true as const,
        message: 'Conventions milestone not yet implemented',
      };
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(result) }],
        structuredContent: result,
      };
    },
  );
}
