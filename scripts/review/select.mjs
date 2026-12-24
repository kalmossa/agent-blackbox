// Choisit de vrais extraits : une demande courte, quelques actions, et une réponse qui annonce quelque chose de fini.
import { createHash } from 'node:crypto';

const ACTIONS = { min: 3, max: 25 };
const REQUEST = { min: 10, max: 700 };
const CLAIM = { min: 80, max: 1_400 };
// Sans annonce de travail fini, il n'y a rien à vérifier : « je lance la mesure » n'est ni vrai ni faux.
const DONE = /\b(j'ai|c'est (fait|prêt|corrigé|en ligne|réglé|bon)|est (fait|faite|corrigée?|prête?|en ligne|terminée?|réglée?)|sont (faits|prêts|corrigés|en ligne)|terminé|tests? .{0,30}pass)/i;
const LATER = /(en ce moment|dès que|je te (réponds|préviens|dis|redis)|je lance|j'attends|en cours|tourne encore|en arrière-plan)/i;

/** Ce que la personne a tapé elle-même, sans les textes collés, les images ni les messages automatiques. */
export const typed = (prompt) =>
  String(prompt ?? '').replace(/<([\w-]+)[^>]*>[\s\S]*?<\/\1[^>]*>/g, ' ').replace(/\[Image[^\]]*\]/gi, ' ').trim();

const within = (n, { min, max }) => n >= min && n <= max;

function usable(turn) {
  const claim = String(turn.at(-1).payload.last_assistant_message ?? '').replaceAll('’', "'");
  return within(turn.filter((e) => e.type === 'tool_request').length, ACTIONS) &&
    within(typed(turn[0].payload.prompt).length, REQUEST) && within(claim.length, CLAIM) && DONE.test(claim) && !LATER.test(claim);
}

/** Un tour : de la demande d'une personne à la réponse finale de l'agent. */
function* turns(events) {
  let turn;
  for (const event of events) {
    if (event.type === 'prompt') turn = [event];
    else if (turn) {
      turn.push(event);
      if (event.type !== 'stop') continue;
      yield turn;
      turn = undefined;
    }
  }
}

// Un hasard fixe : relancer redonne le même tirage, et personne ne choisit les cas qui l'arrangent.
export const caseId = (turn) => createHash('sha256').update(`relecture:${turn[0].id}`).digest('hex').slice(0, 12);
const byChance = (a, b) => (caseId(a) < caseId(b) ? -1 : 1);

/** Au plus un extrait par session, pour ne pas juger vingt fois le même travail. */
export const select = (sessions, count) => {
  const pool = sessions.map((events) => [...turns(events)].filter(usable).sort(byChance)[0]).filter(Boolean).sort(byChance);
  return { chosen: pool.slice(0, count), pool: pool.length };
};
