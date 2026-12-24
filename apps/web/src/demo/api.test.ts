import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  answerApproval, checkIntegrity, listApprovals, listEvents, listInvestigations, listSessions, playLive, restore, setPolicy,
  startInvestigation, subscribe, tamper,
} from './api';

const silent = { event: () => {}, finding: () => {}, approval: () => {}, investigation: () => {}, mission: () => {}, open: () => {}, down: () => {} };
/** Laisse passer le temps, calculs d'empreintes compris. */
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const settle = (check: () => Promise<void>) =>
  vi.waitFor(async () => {
    await wait(1_000);
    await check();
  }, 10_000);

describe('démo en ligne', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    subscribe(silent);
  });
  afterEach(() => vi.useRealTimers());

  it('recalcule dans le navigateur les empreintes faites par le serveur', async () => {
    for (const session of await listSessions()) {
      expect(await checkIntegrity(session.id), session.title!).toEqual({ valid: true, checked: session.eventCount, brokenAt: null });
    }
  });

  it('voit une étape réécrite, puis la remise en état', async () => {
    const event = tamper('agent-boutique')!;
    expect(await checkIntegrity('agent-boutique')).toMatchObject({ valid: false, brokenAt: event.id });
    restore('agent-boutique');
    expect(await checkIntegrity('agent-boutique')).toMatchObject({ valid: true });
  });

  it.each([
    [true, 'ls uploads'],
    [false, 'à toi de décider'],
  ])('joue la suite selon la réponse du visiteur (%s)', async (allow, expected) => {
    const id = await playLive();
    await settle(async () => expect(await listApprovals()).toMatchObject([{ status: 'PENDING', rules: ['destructive-command'] }]));
    await answerApproval((await listApprovals())[0]!.id, allow);
    await settle(async () => expect((await listSessions())[0]).toMatchObject({ id, status: 'ENDED' }));
    expect((await listEvents(id)).map((e) => e.summary).join('\n')).toContain(expected);
    expect(await checkIntegrity(id)).toMatchObject({ valid: true });
  });

  it('applique la règle choisie par le visiteur, sans rien demander', async () => {
    await setPolicy('destructive-command', 'deny');
    const id = await playLive();
    await settle(async () => expect((await listSessions())[0]).toMatchObject({ id, status: 'ENDED' }));
    expect(await listApprovals()).toEqual([]);
    expect((await listEvents(id)).map((e) => e.summary).join('\n')).toContain('Refusé par la règle');
    await setPolicy('destructive-command', 'ask');
  });

  it('rejoue une vraie enquête, et le dit quand la question n’est pas enregistrée', async () => {
    expect((await startInvestigation('test-affaibli')).status).toBe('RUNNING');
    await settle(async () => expect((await listInvestigations('test-affaibli'))[0]).toMatchObject({ status: 'DONE', report: { verdict: 'misleading' } }));
    expect(await startInvestigation('test-affaibli', 'Autre question ?')).toMatchObject({ status: 'FAILED' });
  });
});
