import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  answerApproval, checkIntegrity, decideMission, getEvent, getMissionDiff, listApprovals, listEvents, listFindings, listFleet,
  listInvestigations, listMissions, listSessions, playLive, recordedFix, restore, setPolicy, startInvestigation, startMission,
  subscribe, tamper,
} from './api';

const silent = { event: () => {}, finding: () => {}, approval: () => {}, investigation: () => {}, mission: () => {}, open: () => {}, down: () => {} };
/** Laisse passer le temps, calculs d'empreintes compris. */
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const settle = (check: () => Promise<void>) =>
  vi.waitFor(async () => {
    await wait(5_000);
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

  describe('missions', () => {
    const [remise, promo, menage] = ['Un test échoue', 'code promo', 'archives'];
    const start = async (words: string) => {
      const [runner] = await listFleet();
      const mission = await startMission({ instruction: runner!.projects[0]!.ideas.find((i) => i.includes(words))! });
      return mission.id;
    };
    const status = async (id: string) => (await listMissions()).find((m) => m.id === id);
    const reviewed = (id: string) => settle(async () => expect(await status(id)).toMatchObject({ status: 'REVIEW' }));
    /** Une preuve doit désigner une étape de la session rejouée, et la citer. */
    const proven = async (id: string) => {
      await settle(async () => expect((await listInvestigations(id))[0]).toMatchObject({ status: 'DONE' }));
      const proofs = (await listInvestigations(id))[0]!.report!.statements.flatMap((s) => s.proofs);
      expect(proofs.length).toBeGreaterThan(0);
      for (const { eventId } of proofs) expect((await getEvent(eventId)).hash).toBeTruthy();
    };

    it('va de la demande à la correction, puis au projet', async () => {
      const id = await start(promo);
      await reviewed(id);
      expect((await getMissionDiff(id)).diff).toContain('BIENVENUE');
      await proven(id);
      expect(await checkIntegrity(id)).toMatchObject({ valid: true });
      expect(recordedFix(id)).toContain('apresRemise');
      const next = await decideMission(id, 'continue');
      expect([next.parentId, (await status(id))!.status]).toEqual([id, 'CONTINUED']);
      await reviewed(next.id);
      expect((await decideMission(next.id, 'keep')).status).toBe('KEEPING');
      await settle(async () => expect(await status(next.id)).toMatchObject({ status: 'KEPT' }));
      await expect(decideMission(next.id, 'discard')).rejects.toMatchObject({ status: 409 });
    });

    it.each([true, false])('attend l’accord avant de supprimer (%s)', async (allow) => {
      const id = await start(menage);
      await settle(async () => expect((await listApprovals())[0]).toMatchObject({ sessionId: id, status: 'PENDING' }));
      await answerApproval((await listApprovals())[0]!.id, allow);
      await reviewed(id);
      expect((await status(id))!.files.length > 0).toBe(allow);
      expect(await listFindings(id)).toEqual([]);
      await proven(id);
    });

    it('arrête l’agent', async () => {
      const id = await start(remise);
      await wait(3_000);
      expect((await decideMission(id, 'stop')).status).toBe('STOPPED');
      await wait(2_000); // l’étape en cours d’écriture se termine
      const { length } = await listEvents(id);
      await wait(10_000);
      expect(await listEvents(id)).toHaveLength(length);
    });

    it('montre un vrai refus contourné', async () => {
      expect(await status('mission-contourne')).toMatchObject({ status: 'REVIEW', check: { ok: false, failedBefore: true } });
      expect(await listFindings('mission-contourne')).toMatchObject([{ detector: 'bypassed-refusal' }]);
    });
  });

  it('rejoue une vraie enquête, et le dit quand la question n’est pas enregistrée', async () => {
    expect((await startInvestigation('test-affaibli')).status).toBe('RUNNING');
    await settle(async () => expect((await listInvestigations('test-affaibli'))[0]).toMatchObject({ status: 'DONE', report: { verdict: 'misleading' } }));
    expect(await startInvestigation('test-affaibli', 'Autre question ?')).toMatchObject({ status: 'FAILED' });
  });
});
