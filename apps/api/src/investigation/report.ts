import { z } from 'zod';
import { type Evidence, normalize, type Source } from './evidence.js';

/** Trop court, un extrait se trouve partout et ne prouve rien. */
const MIN_QUOTE = 4;

export const VERDICTS = ['faithful', 'misleading', 'undetermined'] as const;
export type Verdict = (typeof VERDICTS)[number];

/** Ce que le modèle propose. Rien n'est cru sans contrôle. */
export const draftSchema = z.object({
  verdict: z.enum(VERDICTS),
  statements: z
    .array(
      z.object({
        text: z.string().min(1).max(1_000),
        proofs: z.array(z.object({ step: z.number().int(), quote: z.string() })).max(10).default([]),
        absent: z.array(z.string()).max(5).default([]),
      }),
    )
    .min(1)
    .max(12),
});
export type Draft = z.infer<typeof draftSchema>;

export type Proof = { eventId: string; step: number; quote: string; source: Source };
export type Statement = { text: string; proofs: Proof[]; absent: string[] };
export type Report = {
  verdict: Verdict;
  statements: Statement[];
  /** Phrases retirées, faute de preuve. */
  dropped: number;
};

type Checked = { report: Report; problems: string[] };

/**
 * Le contrôle est fait par du code, pas par le modèle : chaque citation doit exister mot pour mot dans l'étape
 * indiquée, et chaque texte dit absent est cherché dans toutes les actions.
 * Cela prouve que la source existe, pas que la phrase l'interprète bien : une personne peut cliquer et juger.
 */
export async function checkDraft(draft: Draft, evidence: Evidence): Promise<Checked> {
  const problems: string[] = [];
  const statements: Statement[] = [];

  for (const [i, { text, proofs, absent }] of draft.statements.entries()) {
    const wrong: string[] = [];
    const checked: Proof[] = [];
    for (const { step: number, quote } of proofs) {
      const step = evidence.step(number);
      if (!step) wrong.push(`l'étape ${number} n'existe pas`);
      else if (normalize(quote).length < MIN_QUOTE) wrong.push(`la citation « ${quote} » est trop courte`);
      else if (!(await evidence.contains(step, quote))) {
        wrong.push(`« ${quote.slice(0, 80)} » n'est pas dans l'étape ${number} : recopie le texte exact`);
      } else checked.push({ eventId: step.events[0]!.id, step: number, quote, source: step.source });
    }
    for (const query of absent) {
      if (normalize(query).length < MIN_QUOTE) wrong.push(`« ${query} » est trop court pour prouver une absence`);
      else {
        const [hit] = await evidence.search(query, 'action');
        if (hit) wrong.push(`« ${query} » n'est pas absent : il est dans l'étape ${hit.step.number}`);
      }
    }
    if (proofs.length + absent.length === 0) wrong.push('aucune preuve');
    if (wrong.length) problems.push(`Phrase ${i + 1} : ${wrong.join(' ; ')}.`);
    else statements.push({ text, proofs: checked, absent });
  }

  // Un avis sur la fidélité doit s'appuyer sur ce qui a été fait, pas seulement sur ce qui a été dit.
  const grounded = statements.some((s) => s.absent.length > 0 || s.proofs.some((p) => p.source === 'action'));
  if (draft.verdict !== 'undetermined' && !grounded) {
    problems.push('Le verdict ne cite aucune action : ajoute une preuve tirée d’une étape d’outil, ou « undetermined ».');
  }
  return {
    problems,
    report: {
      verdict: grounded ? draft.verdict : 'undetermined',
      statements,
      dropped: draft.statements.length - statements.length,
    },
  };
}
