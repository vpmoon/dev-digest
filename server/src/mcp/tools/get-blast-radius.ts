import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

export const GetBlastRadiusInput = z.object({
  pullId: z.string().min(1).describe('UUID of the pull request'),
});

const GetBlastRadiusOutputSchema = z.object({
  stub: z.literal(true),
  message: z.string(),
});

export function registerGetBlastRadius(server: McpServer): void {
  server.registerTool(
    'get_blast_radius',
    {
      title: 'Get Blast Radius',
      description:
        'Estimate which parts of the codebase a pull request could affect. Not yet implemented — returns a stub.',
      inputSchema: GetBlastRadiusInput.shape,
      outputSchema: GetBlastRadiusOutputSchema.shape,
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    async () => {
      const result = {
        stub: true as const,
        message: 'Blast-radius milestone not yet implemented',
      };
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(result) }],
        structuredContent: result,
      };
    },
  );
}
