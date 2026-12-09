import { z } from 'zod';

export const ConventionsSummary = z.object({
  repoId: z.string(),
  degraded: z.boolean().optional(),
  degradedReason: z.string().optional(),
  namingPatterns: z.array(z.string()),
  fileStructurePatterns: z.array(z.string()),
  importPatterns: z.array(z.string()),
  testFilePatterns: z.array(z.string()),
  errorHandlingPatterns: z.array(z.string()),
});
export type ConventionsSummary = z.infer<typeof ConventionsSummary>;
