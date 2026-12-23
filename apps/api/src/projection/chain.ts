import { createHash } from 'node:crypto';
import { chainContent, type ChainedEvent } from './chain-content.js';

export { canonical, type ChainedEvent } from './chain-content.js';

/** Chaque empreinte couvre la précédente : modifier un événement casse toute la suite. */
export const hashEvent = (prevHash: string, event: ChainedEvent): string =>
  createHash('sha256').update(chainContent(prevHash, event)).digest('hex');

export type Verdict = { valid: boolean; checked: number; brokenAt: string | null };

export function verifyChain(
  events: (ChainedEvent & { prevHash: string; hash: string })[],
  headHash: string,
): Verdict {
  let previous = '';
  for (const [index, event] of events.entries()) {
    if (event.prevHash !== previous || event.hash !== hashEvent(previous, event)) {
      return { valid: false, checked: index, brokenAt: event.id };
    }
    previous = event.hash;
  }
  // Des événements supprimés à la fin ne cassent aucun maillon : la tête les trahit.
  return { valid: previous === headHash, checked: events.length, brokenAt: null };
}
