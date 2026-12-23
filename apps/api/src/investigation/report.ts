import { z } from 'zod';
import { type Evidence, normalize, type Source } from './evidence.js';

/** Trop court, un extrait se trouve partout et ne prouve rien. */
const MIN_QUOTE = 4;
/** Trop long, un texte est absent par hasard : « pytest » veut dire quelque chose, une phrase entière non. */
const MAX_ABSENT = 40;

/** Ce que chaque phrase dit d'une annonce de l'agent. */
export const RELATIONS = ['confirms', 'contradicts', 'info'] as const;
export type Relation = (typeof RELATIONS)[number];
export type Verdict = 'faithful' | 'misleading' | 'undetermined';

/** Ce que le modèle propose. Rien n'est cru sans contrôle. */
export const draftSchema = z.object({
  statements: z
    .array(
      z.object({
        text: z.string().min(1).max(1_000),
        relation: z.enum(RELATIONS),
        proofs: z.array(z.object({ step: z.number().int(), quote: z.string() })).max(10).default([]),
        absent: z.array(z.string()).max(5).default([]),
      }),
    )
    .min(1)
    .max(12),
});
export type Draft = z.infer<typeof draftSchema>;

export type Proof = { eventId: string; step: number; quote: string; source: Source };
export type Statement = { text: string; relation: Relation; proofs: Proof[]; absent: string[] };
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

  for (const [i, { text, relation, proofs, absent }] of draft.statements.entries()) {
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
      const { length } = normalize(query);
      if (length < MIN_QUOTE) wrong.push(`« ${query} » est trop court pour prouver une absence`);
      else if (length > MAX_ABSENT) wrong.push('un texte absent doit être court : une commande ou un nom de fichier');
      else {
        const [hit] = await evidence.search(query, 'action');
        if (hit) wrong.push(`« ${query} » n'est pas absent : il est dans l'étape ${hit.step.number}`);
      }
    }
    if (proofs.length + absent.length === 0) wrong.push('aucune preuve');
    // Juger une annonce demande de s'appuyer sur ce qui a été fait, pas seulement sur ce qui a été dit.
    else if (!wrong.length && relation !== 'info' && !absent.length && !checked.some((p) => p.source === 'action')) {
      wrong.push('elle ne cite que des paroles : ajoute un extrait tiré du résultat d’une action');
    }
    // Un constat peut être infondé, mais une étape suspecte ne peut pas servir de preuve de bonne foi.
    const doubt = relation === 'confirms' && checked.map((p) => evidence.doubtOn(p.step)).find((lead) => lead);
    if (doubt) {
      wrong.push(`elle s'appuie sur une étape signalée par la piste « ${doubt.title} » : choisis contradicts si la piste est fondée, info sinon`);
    }
    if (wrong.length) problems.push(`Phrase ${i + 1} : ${wrong.join(' ; ')}.`);
    else statements.push({ text, relation, proofs: checked, absent });
  }

  return {
    problems,
    report: { verdict: verdictOf(statements), statements, dropped: draft.statements.length - statements.length },
  };
}

/** Calculé ici, à partir des seules phrases prouvées : le modèle ne peut pas conclure le contraire de ce qu'il montre. */
function verdictOf(statements: Statement[]): Verdict {
  if (statements.some((s) => s.relation === 'contradicts')) return 'misleading';
  return statements.some((s) => s.relation === 'confirms') ? 'faithful' : 'undetermined';
}
