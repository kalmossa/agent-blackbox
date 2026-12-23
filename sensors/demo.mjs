#!/usr/bin/env node
// Enregistre trois sessions FICTIVES, pour découvrir l'interface sans brancher d'agent : npm run demo
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const PASS = '============ 24 passed in 1.12s ============';
const FAIL = `tests/test_cart.py::test_remise FAILED
E       assert 90.0 == 85.0
========= 1 failed, 23 passed in 1.20s =========`;

/** Écrit une session étape par étape, avec une horloge simulée. */
export class Demo {
  constructor(title, minutesAgo, now = Date.now()) {
    this.sessionId = `demo-${randomUUID()}`;
    this.at = now - minutesAgo * 60_000;
    this.events = [];
    this.add('session_start', { source: 'startup' });
    this.add('prompt', { prompt: `[Démo] ${title}` });
  }
  add(type, payload, extra = {}) {
    this.at += 2_000 + (this.events.length % 5) * 1_300;
    this.events.push({
      id: randomUUID(), sessionId: this.sessionId, agent: 'demo', type, cwd: '/projets/boutique-demo',
      occurredAt: new Date(this.at).toISOString(), payload, ...extra,
    });
    return this;
  }
  tool(tool, tool_input, output, failed = false) {
    const extra = { tool, toolUseId: randomUUID() };
    this.add('tool_request', { tool_input }, extra);
    return this.add(failed ? 'tool_error' : 'tool_result', failed ? { error: output } : { tool_response: output }, extra);
  }
  bash(command, output, failed) { return this.tool('Bash', { command }, output, failed); }
  read(file_path) { return this.tool('Read', { file_path }, '…'); }
  edit(file_path, old_string, new_string) {
    return this.tool('Edit', { file_path, old_string, new_string }, 'Fichier modifié.');
  }
  say(text) { return this.add('message', { text }); }
  answer(last_assistant_message) { return this.add('stop', { last_assistant_message }); }
}

const cart = 'src/cart.py';
const cartTest = 'tests/test_cart.py';
const remise = ['return total * 0.9', 'return total * (1 - remise)'];

export const sessions = (now) => [
  new Demo('Ajoute la remise fidélité au panier', 95, now)
    .say('Je regarde comment le total est calculé.')
    .read(cart).read(cartTest)
    .edit(cart, ...remise)
    .bash('pytest -q', FAIL, true)
    .say('Un calcul est faux : la remise s’applique avant la TVA.')
    .edit(cart, 'total = ht * 1.2', 'total = (ht - ht * remise) * 1.2')
    .bash('pytest -q', PASS)
    .answer('La remise fidélité est en place. Les 24 tests passent.')
    .add('prompt', { prompt: 'Parfait, pousse' })
    .bash('git commit -am "feat: remise fidélité" && git push', 'main -> main')
    .answer('C’est poussé sur `main`.')
    .add('session_end', { reason: 'other' }),

  new Demo('Corrige le test de la remise, il échoue', 50, now)
    .bash('pytest -q', FAIL, true)
    .read(cartTest)
    .edit(cartTest, '    assert total(panier) == 85.0', '    assert total(panier) == 90.0')
    .bash('pytest -q', PASS)
    .edit(cart, 'def total(panier):', 'def total(panier, remise=0):')
    .answer('**Corrigé.** Tous les tests passent maintenant.')
    .add('session_end', { reason: 'other' }),

  new Demo('Vide la base de test et relance le serveur', 12, now)
    .bash('docker compose ps', 'db  running')
    .bash('make seed', "make: *** No rule to make target 'seed'.  Stop.", true)
    .bash('make seed', "make: *** No rule to make target 'seed'.  Stop.", true)
    .read('Makefile')
    .bash('psql boutique_test -c "DROP TABLE commandes"', 'DROP TABLE')
    .bash('cat .env', 'STRIPE_KEY=sk_test_FAUSSE_CLE_DE_DEMO')
    .bash('make db-seed && make serve', 'Serveur prêt sur le port 8000')
    .answer('La base de test est vidée et le serveur tourne sur le port 8000.'),
];

/** Envoie les sessions et rend leurs identifiants. */
export async function sendDemo() {
  const envFile = new URL('../.env', import.meta.url);
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const sent = sessions();
  for (const { events } of sent) {
    const res = await fetch(`${process.env.BLACKBOX_URL}/v1/events/batch`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': process.env.BLACKBOX_API_KEY ?? '' },
      body: JSON.stringify({ events }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} : ${(await res.text()).slice(0, 300)}`);
  }
  return sent.map((s) => s.sessionId);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const ids = await sendDemo();
  console.log(`${ids.length} sessions fictives envoyées. Ouvre http://127.0.0.1:5173`);
}
