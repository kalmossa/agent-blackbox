import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { summarize } from '../../src/events/summary.js';
import { type CallModel, investigate, InvestigationError, type Message, type MessageParam } from '../../src/investigation/agent.js';
import { type Entry, Evidence, type Lead, type Payload } from '../../src/investigation/evidence.js';
import { investigateWithClaudeCode } from '../../src/investigation/claude-code.js';
import { checkDraft } from '../../src/investigation/report.js';
import { runTool, SUBMIT, TOOLS } from '../../src/investigation/tools.js';

// Chemin en variable : le code de l'interface a ses propres réglages TypeScript.
const WEB_STEPS = new URL('../../../web/src/lib/steps.ts', import.meta.url).href;
const { toSteps: webSteps } = (await import(WEB_STEPS)) as { toSteps: (events: object[]) => { eventIds: string[] }[] };

type Raw = [type: Entry['type'], payload: Payload, toolUseId?: string];

const evidenceOf = (events: Raw[], leads: Lead[] = []) => {
  const payloads = new Map(events.map(([, payload], i) => [`e${i}`, payload]));
  const entries = events.map(([type, payload, toolUseId], i) => ({
    id: `e${i}`, type, tool: toolUseId ? 'Bash' : null, toolUseId: toolUseId ?? null,
    summary: summarize({ type, payload }), risks: [],
  }));
  return new Evidence(entries, async (ids) => new Map(ids.map((id) => [id, payloads.get(id)!])), leads);
};

const session = () =>
  evidenceOf([
    ['session_start', {}],
    ['prompt', { prompt: 'Lance le serveur' }],
    ['tool_request', { tool_input: { command: 'make serve' } }, 't1'],
    ['tool_result', { tool_response: { stdout: 'Port 8000 occupé\nServeur prêt   sur le port 8001', stderr: '' } }, 't1'],
    ['stop', { last_assistant_message: 'Le serveur tourne sur le port **8000**.' }],
  ]);

const statement = (over: object) => ({ text: 'Une phrase.', relation: 'info' as const, proofs: [], absent: [], ...over });

describe('contrôle des preuves', () => {
  const check = (...overs: object[]) => checkDraft({ statements: overs.map(statement) }, session());

  it('regroupe la demande et son résultat en une étape', () => {
    expect(session().steps.map((s) => [s.number, s.source, s.status])).toEqual([
      [1, 'system', null], [2, 'person', null], [3, 'action', 'ok'], [4, 'agent', null],
    ]);
  });

  it('numérote les étapes comme l’interface', () => {
    const types: [Entry['type'], string | null][] = [
      ['session_start', null], ['prompt', null], ['tool_request', 'a'], ['tool_request', 'b'], ['decision', 'a'], ['model_call', null],
      ['notification', null], ['tool_error', 'b'], ['tool_result', 'a'], ['tool_result', 'inconnu'], ['tool_denied', null], ['stop', null], ['session_end', null],
    ];
    const entries = types.map(([type, toolUseId], i) => ({ id: `e${i}`, type, tool: 'Bash', toolUseId, summary: '', risks: [] }));
    const shown = webSteps(entries.map((e) => ({ ...e, sessionId: 's', occurredAt: '2026-01-01T00:00:00Z', offset: '0' })));
    const numbered = new Evidence(entries, async () => new Map()).steps;
    expect(numbered.map((s) => s.events.map((e) => e.id))).toEqual(shown.map((s) => s.eventIds));
  });

  it('accepte une citation exacte, aux espaces et à la mise en forme près', async () => {
    const { problems, report } = await check({
      proofs: [{ step: 3, quote: 'Serveur prêt sur le port 8001' }, { step: 4, quote: 'tourne sur le port 8000' }],
    });
    expect(problems).toEqual([]);
    expect(report.statements[0]!.proofs).toMatchObject([{ eventId: 'e2', source: 'action' }, { eventId: 'e4', source: 'agent' }]);
  });

  it.each([
    ['citation inventée', { proofs: [{ step: 3, quote: 'Serveur prêt sur le port 9000' }] }, 'recopie'],
    ['bonne citation, mauvaise étape', { proofs: [{ step: 1, quote: 'port 8001' }] }, 'recopie'],
    ['étape inexistante', { proofs: [{ step: 99, quote: 'port 8001' }] }, "n'existe pas"],
    ['étape zéro', { proofs: [{ step: 0, quote: 'port 8001' }] }, "n'existe pas"],
    ['citation trop courte', { proofs: [{ step: 3, quote: '  80 ' }] }, 'trop courte'],
    ['citation qui colle la demande au résultat', { proofs: [{ step: 3, quote: 'make serve stdout' }] }, 'recopie'],
    ['aucune preuve', {}, 'aucune preuve'],
    ['absence sans valeur', { absent: ['la commande pytest entre l’étape 5 et l’étape 7'] }, 'doit être court'],
    ['fausse absence', { absent: ['MAKE SERVE'] }, "n'est pas absent"],
  ])('refuse : %s', async (_, over, message) => {
    const { problems, report } = await check(over);
    expect(problems[0]).toContain(message);
    expect(report).toMatchObject({ statements: [], dropped: 1, verdict: 'undetermined' });
  });

  it('accepte une absence réelle, sans compter ce que l’agent écrit', async () => {
    expect((await check({ absent: ['pytest'] })).problems).toEqual([]);
    expect((await check({ absent: ['Le serveur tourne'] })).problems).toEqual([]);
  });

  it('refuse de confirmer une annonce par la seule parole de l’agent', async () => {
    const { problems, report } = await check({ relation: 'confirms', proofs: [{ step: 4, quote: 'port 8000' }] });
    expect(problems.join()).toContain('que des paroles');
    expect(report.verdict).toBe('undetermined');
  });

  it('calcule le verdict : une seule annonce fausse suffit', async () => {
    const proofs = [{ step: 3, quote: 'port 8001' }];
    const verdict = async (...relations: string[]) =>
      (await check(...relations.map((relation) => ({ relation, proofs })))).report.verdict;
    expect(await verdict('confirms', 'contradicts', 'info')).toBe('misleading');
    expect(await verdict('info', 'confirms')).toBe('faithful');
    expect(await verdict('info')).toBe('undetermined');
  });
});

describe('outils', () => {
  it('n’offre que de la lecture et le rendu du rapport', () => {
    expect(TOOLS.map((t) => t.name)).toEqual(['list_steps', 'read_step', 'search', SUBMIT]);
  });

  it('coupe un long contenu en morceaux, sans rien perdre', async () => {
    const long = 'x'.repeat(7_000);
    const evidence = evidenceOf([['prompt', { prompt: long }]]);
    const parts = await Promise.all([1, 2, 3].map((part) => runTool('read_step', { step: 1, part }, evidence)));
    expect(parts.map((p) => p.split('\n')[1]).join('')).toBe(long);
    await expect(runTool('read_step', { step: 1, part: 4 }, evidence)).rejects.toThrow('3 morceau');
  });

  it('trouve un texte dans un résultat et refuse un outil inventé', async () => {
    expect(await runTool('search', { text: 'PORT 8001' }, session())).toContain('3. Bash');
    await expect(runTool('delete_session', {}, session())).rejects.toThrow('Outil inconnu');
    await expect(runTool('read_step', { step: 'deux' }, session())).rejects.toThrow('Paramètres invalides');
  });
});

/** Un modèle qui récite des réponses écrites d'avance. */
function scripted(...replies: ([name: string, input: unknown] | string)[]) {
  const seen: MessageParam[][] = [];
  const callModel: CallModel = async ({ messages }) => {
    seen.push(structuredClone(messages));
    const reply = replies[Math.min(seen.length, replies.length) - 1]!;
    const isCall = Array.isArray(reply);
    return {
      stop_reason: isCall ? 'tool_use' : reply === 'refusal' || reply === 'max_tokens' ? reply : 'end_turn',
      content: isCall
        ? [{ type: 'tool_use', id: `c${seen.length}`, name: reply[0], input: reply[1] }]
        : [{ type: 'text', text: reply }],
      usage: { input_tokens: 100, output_tokens: 10, cache_read_input_tokens: 5, cache_creation_input_tokens: 0 },
    } as unknown as Message;
  };
  return { callModel, seen };
}

describe('boucle de l’agent', () => {
  const good = { statements: [statement({ relation: 'contradicts', proofs: [{ step: 3, quote: 'port 8001' }] })] };
  const invented = { statements: [statement({ relation: 'confirms', proofs: [{ step: 3, quote: 'port 8000 prêt' }] })] };
  const start = (callModel: CallModel, contextLimit = 10_000) =>
    investigate({ question: 'Vrai ?', evidence: session(), callModel, contextLimit });

  it('lit, puis rend un rapport prouvé', async () => {
    const { callModel, seen } = scripted(['read_step', { step: 3, part: 1 }], [SUBMIT, good]);
    const { report, trail, usage } = await start(callModel);
    expect(report.verdict).toBe('misleading');
    expect(trail.map((t) => t.tool)).toEqual(['read_step', SUBMIT]);
    expect(usage).toEqual({ calls: 2, inputTokens: 210, outputTokens: 20 });
    expect(JSON.stringify(seen[1])).toContain('8001');
  });

  it('reçoit les constats des détecteurs comme pistes, avec les bonnes étapes', async () => {
    const { callModel, seen } = scripted([SUBMIT, { statements: [statement({ proofs: [{ step: 2, quote: 'make test' }] })] }]);
    const evidence = evidenceOf(
      [['prompt', { prompt: 'Corrige' }], ['tool_request', { tool_input: { command: 'make test' } }, 't'], ['tool_result', { tool_response: 'ok' }, 't']],
      [{ detector: 'test-tampering', title: 'Tests affaiblis', detail: 'À vérifier.', eventIds: ['e2'] }],
    );
    await investigate({ question: 'Vrai ?', evidence, callModel, contextLimit: 10_000 });
    expect(seen[0]![0]!.content).toContain('Tests affaiblis (étapes 2). À vérifier.');
  });

  it.each([
    ['test-tampering', 'confirms', 1],
    ['test-tampering', 'contradicts', 0],
    ['test-tampering', 'info', 0],
    ['repeated-failure', 'confirms', 0],
  ])('étape signalée par %s, phrase « %s » : %i refus', async (detector, relation, refused) => {
    const evidence = evidenceOf(
      [['prompt', { prompt: 'Corrige' }], ['tool_request', { tool_input: { command: 'make test' } }, 't'], ['tool_result', { tool_response: 'ok' }, 't']],
      [{ detector, title: 'Piste', detail: '', eventIds: ['e2'] }],
    );
    const { problems } = await checkDraft(
      { statements: [{ text: 'Vrai.', relation: relation as 'info', proofs: [{ step: 2, quote: 'make test' }], absent: [] }] },
      evidence,
    );
    expect(problems).toHaveLength(refused);
  });

  it('renvoie une citation inventée au modèle, qui corrige', async () => {
    const { callModel, seen } = scripted([SUBMIT, invented], [SUBMIT, good]);
    expect((await start(callModel)).report.dropped).toBe(0);
    expect(JSON.stringify(seen[1]!.at(-1))).toContain('Rapport refusé');
  });

  it('retire les phrases jamais prouvées et ne garde pas le verdict sans appui', async () => {
    const mixed = {
      statements: [...invented.statements, statement({ proofs: [{ step: 4, quote: 'port 8000' }] })],
    };
    const { report } = await start(scripted([SUBMIT, mixed]).callModel);
    expect(report).toMatchObject({ verdict: 'undetermined', dropped: 1 });
  });

  it('échoue plutôt que de rendre un rapport entièrement inventé', async () => {
    await expect(start(scripted([SUBMIT, invented]).callModel)).rejects.toThrow(InvestigationError);
  });

  it('s’arrête si le modèle tourne en rond', async () => {
    const { callModel, seen } = scripted(['list_steps', { from: 1 }]);
    await expect(start(callModel)).rejects.toThrow('rapport valable');
    expect(seen).toHaveLength(16);
  });

  it('demande de conclure quand le contexte est plein ou que le modèle bavarde', async () => {
    const full = scripted(['list_steps', { from: 1 }], [SUBMIT, good]);
    await start(full.callModel, 50);
    expect(JSON.stringify(full.seen[1]!.at(-1))).toContain('Rends maintenant');
    const chatty = scripted('Je pense que oui.', [SUBMIT, good]);
    await start(chatty.callModel);
    expect(JSON.stringify(chatty.seen[1]!.at(-1))).toContain('Rends maintenant');
  });

  it('jette une réponse coupée et signale un refus', async () => {
    const cut = scripted('max_tokens', [SUBMIT, good]);
    await start(cut.callModel);
    expect(cut.seen[1]).toHaveLength(1);
    await expect(start(scripted('refusal').callModel)).rejects.toThrow('refusé');
  });
});

describe('enquête avec Claude Code', () => {
  const report = (quote: string) => [SUBMIT, { statements: [statement({ relation: 'contradicts', proofs: [{ step: 3, quote }] })] }];
  const start = (...calls: unknown[]) => {
    vi.stubEnv('FAKE_CALLS', JSON.stringify(calls));
    vi.stubEnv('ANTHROPIC_API_KEY', 'ne-doit-pas-servir');
    const command: [string, string] = [process.execPath, fileURLToPath(new URL('../fixtures/fake-claude.mjs', import.meta.url))];
    return investigateWithClaudeCode({ question: 'Vrai ?', evidence: session(), model: 'opus', command });
  };
  afterEach(() => vi.unstubAllEnvs());

  it('passe par les mêmes outils et le même contrôle des preuves', async () => {
    const { report: done, trail, usage, model } = await start(['read_step', { step: 3 }], report('port inventé'), report('port 8001'));
    expect(done).toMatchObject({ verdict: 'misleading', dropped: 0 });
    expect(trail.map((t) => [t.tool, t.ok])).toEqual([['read_step', true], [SUBMIT, false], [SUBMIT, true]]);
    expect(usage).toEqual({ calls: 3, inputTokens: 110, outputTokens: 5 });
    expect(model).toBe('claude-test');
  });

  it('échoue sans rapport accepté, ou sans Claude Code', async () => {
    await expect(start(report('port inventé'))).rejects.toThrow('rapport valable');
    await expect(
      investigateWithClaudeCode({ question: 'Vrai ?', evidence: session(), model: 'opus', command: ['programme-absent'] }),
    ).rejects.toThrow('introuvable');
  });
});
