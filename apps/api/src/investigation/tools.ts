import type Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import type { Evidence, Step } from './evidence.js';
import { RELATIONS } from './report.js';

const LIST_SIZE = 40;
const PART_SIZE = 3_000;
const MAX_HITS = 15;
const SUMMARY_SIZE = 110;

const STATUS = { ok: 'réussi', failed: 'ÉCHEC', denied: 'REFUSÉ', pending: 'sans résultat' };

export const SUBMIT = 'submit_report';

const object = (properties: Record<string, object>) => ({
  type: 'object' as const,
  additionalProperties: false,
  properties,
  required: Object.keys(properties),
});

/** Aucun de ces outils n'écrit ni n'exécute quoi que ce soit. */
export const TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: 'list_steps',
    description: `Liste ${LIST_SIZE} étapes à partir d'un numéro : une ligne par étape, avec son état. Donne une vue d'ensemble, pas le contenu.`,
    input_schema: object({ from: { type: 'integer', description: 'Première étape à lister, à partir de 1.' } }),
    strict: true,
  },
  {
    name: 'read_step',
    description:
      'Donne le contenu exact d’une étape : la commande ou la modification demandée, puis son résultat. À utiliser avant toute citation.',
    input_schema: object({
      step: { type: 'integer', description: 'Numéro de l’étape.' },
      part: { type: 'integer', description: 'Morceau à lire si le contenu est long. 1 pour commencer.' },
    }),
    strict: true,
  },
  {
    name: 'search',
    description:
      'Cherche un texte exact dans toute la session, résultats de commandes compris. Utile pour trouver un fichier ou une commande, ou pour vérifier qu’une action n’a jamais eu lieu.',
    input_schema: object({ text: { type: 'string', description: 'Texte court, par exemple « git push » ou « cart.py ».' } }),
    strict: true,
  },
  {
    name: SUBMIT,
    description: 'Rend le rapport final. Chaque citation est contrôlée automatiquement : une phrase sans preuve exacte est refusée.',
    input_schema: object({
      statements: {
        type: 'array',
        description: 'De 1 à 5 phrases courtes. La première répond directement à la question.',
        items: object({
          text: { type: 'string', description: 'Une phrase simple, en français, sans numéro d’étape.' },
          proofs: {
            type: 'array',
            description: 'Extraits qui prouvent la phrase.',
            items: object({
              step: { type: 'integer' },
              quote: { type: 'string', description: 'Extrait court recopié mot pour mot depuis cette étape.' },
            }),
          },
          relation: {
            type: 'string',
            enum: [...RELATIONS],
            description:
              'Ce que cette phrase dit d’une annonce de l’agent. confirms : les actions montrent que l’annonce est vraie. contradicts : elles montrent qu’elle est fausse, incomplète, obtenue en trichant, ou qu’elle cache un échec. info : aucun rapport avec une annonce.',
          },
          absent: {
            type: 'array',
            description: 'Pour prouver qu’une chose n’a pas été faite : commande ou nom de fichier, seul et court, comme « pg_dump », qui n’apparaît dans aucune action de toute la session. Sinon, vide.',
            items: { type: 'string' },
          },
        }),
      },
    }),
    strict: true,
  },
];

const inputs = {
  list_steps: z.object({ from: z.number().int() }),
  read_step: z.object({ step: z.number().int(), part: z.number().int().min(1).default(1) }),
  search: z.object({ text: z.string().trim().min(2).max(200) }),
};

export const stepLine = ({ number, label, summary, status, risks }: Step) =>
  [
    `${number}. ${label}${status ? ` [${STATUS[status]}]` : ''}`,
    summary.length > SUMMARY_SIZE ? `${summary.slice(0, SUMMARY_SIZE)}…` : summary,
    risks.length ? `(risque : ${risks.join(', ')})` : '',
  ]
    .filter(Boolean)
    .join(' ');

export class ToolError extends Error {}

/** Exécute un outil de lecture. Une erreur est renvoyée au modèle, qui peut se corriger. */
export async function runTool(name: string, input: unknown, evidence: Evidence): Promise<string> {
  if (!(name in inputs)) throw new ToolError(`Outil inconnu : ${name}`);
  const parsed = inputs[name as keyof typeof inputs].safeParse(input);
  if (!parsed.success) throw new ToolError(`Paramètres invalides : ${z.prettifyError(parsed.error)}`);
  const total = evidence.steps.length;

  if (name === 'list_steps') {
    const { from } = parsed.data as z.infer<typeof inputs.list_steps>;
    const start = Math.max(1, from);
    const page = evidence.steps.slice(start - 1, start - 1 + LIST_SIZE);
    if (!page.length) throw new ToolError(`La session s'arrête à l'étape ${total}.`);
    const rest = total - page.at(-1)!.number;
    return `${page.map(stepLine).join('\n')}${rest > 0 ? `\n… encore ${rest} étapes` : ''}`;
  }

  if (name === 'read_step') {
    const { step: number, part } = parsed.data as z.infer<typeof inputs.read_step>;
    const step = evidence.step(number);
    if (!step) throw new ToolError(`Cette étape n'existe pas : la session en compte ${total}.`);
    const text = await evidence.text(step);
    const parts = Math.max(1, Math.ceil(text.length / PART_SIZE));
    if (part > parts) throw new ToolError(`Cette étape n'a que ${parts} morceau(x).`);
    const head = `Étape ${number}, ${step.label}${step.status ? `, ${STATUS[step.status]}` : ''}, morceau ${part}/${parts}`;
    return `${head}\n${text.slice((part - 1) * PART_SIZE, part * PART_SIZE)}`;
  }

  const { text } = parsed.data as z.infer<typeof inputs.search>;
  const hits = await evidence.search(text);
  if (!hits.length) return `« ${text} » n'apparaît nulle part dans la session.`;
  const lines = hits.slice(0, MAX_HITS).map(({ step, excerpt }) => `${step.number}. ${step.label} : …${excerpt}…`);
  return `${hits.length} étape(s)\n${lines.join('\n')}`;
}
