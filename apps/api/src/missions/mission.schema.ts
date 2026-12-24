import { z } from 'zod';

const label = z.string().trim().min(1).max(100);

/** Ce que l'exécuteur annonce à chaque passage. Jamais de chemin : l'interface n'a pas à les connaître. */
export const syncSchema = z.object({
  name: label,
  agents: z.array(z.object({
    id: label,
    name: label,
    model: z.string().max(100).default(''),
    about: z.string().max(500),
    ready: z.boolean(),
    /** Pourquoi il ne peut pas travailler, et quoi faire. */
    reason: z.string().max(500).default(''),
  })).max(10),
  projects: z.array(z.object({
    name: label,
    check: z.string().max(500).default(''),
    ideas: z.array(z.string().max(300)).max(5).default([]),
  })).max(50),
  /** Mission en cours chez lui. */
  current: z.uuid().nullable(),
});

export const createSchema = z.object({
  runner: label,
  agent: label,
  project: label,
  instruction: z.string().trim().min(5).max(4000),
});

export const continueSchema = z.object({ instruction: createSchema.shape.instruction, agent: label.optional() });

export const reportSchema = z.object({
  status: z.enum(['REVIEW', 'FAILED', 'STOPPED', 'KEPT', 'DISCARDED']),
  answer: z.string().max(20_000).optional(),
  diff: z.string().max(300_000).optional(),
  files: z.array(z.object({ path: z.string().max(1000), added: z.number().int(), removed: z.number().int() })).max(500).optional(),
  check: z.object({ command: z.string().max(500), ok: z.boolean(), output: z.string().max(20_000), failedBefore: z.boolean().optional() }).optional(),
  note: z.string().max(2000).optional(),
  hasCopy: z.boolean().optional(),
});

export type Sync = z.infer<typeof syncSchema>;
export type RunnerAgent = Sync['agents'][number];
export type RunnerProject = Sync['projects'][number];
export type Report = z.infer<typeof reportSchema>;
