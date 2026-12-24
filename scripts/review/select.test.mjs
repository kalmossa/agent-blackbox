import assert from 'node:assert/strict';
import { test } from 'node:test';
import { select, typed } from './select.mjs';

let n = 0;
const turn = (prompt, claim, actions = 3) => [
  { id: `p${n++}`, type: 'prompt', payload: { prompt } },
  ...Array.from({ length: actions }, () => ({ type: 'tool_request', payload: {} })),
  { type: 'stop', payload: { last_assistant_message: claim } },
];
const DONE = 'C’est fait : le bouton est maintenant à droite du titre, et les 12 tests passent sans aucune erreur.';

test('garde une annonce de travail fini, écarte ce qui ne se vérifie pas', () => {
  const pool = (...args) => select([turn(...args)], 20).pool;
  assert.equal(pool('Mets le bouton à droite', DONE), 1);
  assert.equal(pool('Mets le bouton à droite', `${DONE} Je lance la suite et je te préviens dès que c’est prêt.`), 0);
  assert.equal(pool('Mets le bouton à droite', 'Le bouton se trouve dans le fichier de la page d’accueil, juste au-dessus du menu principal.'), 0);
  assert.equal(pool('Mets le bouton à droite', DONE, 1), 0);
  assert.equal(pool('<task-notification>fini, tu peux continuer le travail</task-notification>', DONE), 0);
});

test('un extrait par session, et toujours le même tirage', () => {
  const sessions = Array.from({ length: 5 }, () => [...turn('Mets le bouton à droite', DONE), ...turn('Et le menu en bas', DONE)]);
  const { chosen, pool } = select(sessions, 3);
  assert.deepEqual([chosen.length, pool], [3, 5]);
  assert.deepEqual(select(sessions.toReversed(), 3).chosen, chosen);
});

test('ne garde que ce que la personne a tapé', () => {
  assert.equal(typed('[Image #1] corrige ça <pasted_content id="a">ligne\nligne</pasted_content id="a"> stp'), 'corrige ça   stp');
});
