// Les échanges avec la boîte noire : recevoir les missions, et enregistrer ce que fait l'agent local.
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

/** Plus long que l'attente d'une personne côté serveur (MISSION_APPROVAL_TIMEOUT_MS). */
export const DECISION_TIMEOUT_MS = 290_000;

export class Blackbox {
  constructor({ url, runnerKey, sensorKey }) {
    Object.assign(this, { url, runnerKey, sensorKey });
  }

  async post(path, body, { key = this.runnerKey, timeout = 10_000, signal } = {}) {
    const limit = AbortSignal.timeout(timeout);
    const res = await fetch(`${this.url}/v1/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key },
      body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, limit]) : limit,
    });
    if (!res.ok) throw Object.assign(new Error(`La boîte noire répond ${res.status}.`), { status: res.status });
    return res.json();
  }

  sync = (state) => this.post('runner/sync', state);

  /** Le résultat d'une mission ne doit pas se perdre pour une coupure de quelques secondes. */
  async report(id, result) {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.post(`runner/missions/${id}`, result);
      } catch (error) {
        // 4xx : la mission a changé d'état entre-temps, insister ne sert à rien.
        if (error.status < 500 || attempt === 20) throw error;
        await sleep(3_000);
      }
    }
  }
}

/** Écrit la session d'une mission. Ici, pas d'enregistrement veut dire pas d'action : toute panne arrête l'agent. */
export class Recorder {
  constructor(blackbox, { sessionId, agent, cwd, signal }) {
    Object.assign(this, { blackbox, sessionId, agent, cwd, signal });
  }

  #event(type, payload, extra = {}) {
    return { id: randomUUID(), sessionId: this.sessionId, agent: this.agent, type, cwd: this.cwd, occurredAt: new Date().toISOString(), payload, ...extra };
  }

  add(type, payload, extra) {
    // Une mission arrêtée garde sa fin : l'enregistrement ne dépend pas du signal d'arrêt.
    return this.blackbox.post('events', this.#event(type, payload, extra), { key: this.blackbox.sensorKey });
  }

  /** Demande la permission avant d'agir. Peut attendre la réponse d'une personne. */
  decide(tool, toolUseId, input) {
    return this.blackbox.post('decisions', this.#event('tool_request', { tool_input: input }, { tool, toolUseId }), {
      key: this.blackbox.sensorKey, timeout: DECISION_TIMEOUT_MS, signal: this.signal,
    });
  }
}
