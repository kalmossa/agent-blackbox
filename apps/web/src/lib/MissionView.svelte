<script lang="ts">
  import { onMount } from 'svelte';
  import {
    type AgentEvent, ApiError, decideMission, type Finding, getMissionDiff, listEvents, listFindings, type Mission,
  } from './api';
  import { correction } from './correction';
  import { DEMO, recordedFix } from './demo';
  import { count, date, duration } from './format';
  import Investigation from './Investigation.svelte';
  import { isActive, isOver, STATUS } from './missions';
  import Patch from './Patch.svelte';
  import Rich from './Rich.svelte';
  import { store } from './state.svelte';
  import { indexByEvent, toSteps } from './steps';

  let { mission }: { mission: Mission } = $props();

  let events = $state.raw<AgentEvent[]>([]);
  let findings = $state.raw<Finding[]>([]);
  let diff = $state('');
  let busy = $state(false);
  let error = $state('');
  let fixing = $state(false);
  let request = $state('');

  const steps = $derived(toSteps(events).filter((s) => !['session_start', 'session_end', 'stop', 'prompt'].includes(s.type)));
  const indexes = $derived(indexByEvent(toSteps(events)));
  /** Entre deux actions, le modèle réfléchit : parfois plus d'une minute avec un modèle local. */
  const thinking = $derived(mission.status === 'RUNNING' && steps.length > 0 && steps.at(-1)!.state !== 'running');
  const canDecide = $derived(store.user?.role === 'OPERATOR' && !store.user.totpMissing);
  const recorded = $derived(events.length > 0);
  const session = $derived(`#/s/${encodeURIComponent(mission.id)}`);
  const investigation = $derived(store.investigations.find((i) => i.sessionId === mission.id));
  const child = $derived(store.missions.find((m) => m.parentId === mission.id));
  const elapsed = $derived(
    mission.startedAt ? (mission.finishedAt ? Date.parse(mission.finishedAt) : store.now) - Date.parse(mission.startedAt) : 0,
  );

  const merge = <T extends { id: string }>(known: T[], added: T[]) => {
    const ids = new Set(known.map((k) => k.id));
    const fresh = added.filter((a) => !ids.has(a.id));
    return fresh.length ? [...known, ...fresh] : known;
  };

  async function load() {
    // Une mission qui attend son tour n'a pas encore de session.
    const [e, f] = await Promise.all([listEvents(mission.id).catch(() => []), listFindings(mission.id).catch(() => [])]);
    events = merge(e, events);
    findings = merge(f, findings);
  }
  onMount(() => {
    void load();
    return store.watch((e, f) => {
      events = merge(events, e.filter((x) => x.sessionId === mission.id));
      findings = merge(findings, f.filter((x) => x.sessionId === mission.id));
    });
  });
  let wasConnected = store.connected;
  $effect(() => {
    if (store.connected && !wasConnected) void load();
    wasConnected = store.connected;
  });

  $effect(() => {
    if (!mission.files.length) return;
    getMissionDiff(mission.id).then((r) => (diff = r.diff), () => (error = 'Impossible de charger les changements. Recharge la page.'));
  });

  async function act(verb: 'stop' | 'keep' | 'discard' | 'continue', instruction?: string) {
    busy = true;
    error = '';
    try {
      const updated = await decideMission(mission.id, verb, instruction);
      store.addMission(updated);
      if (verb === 'continue') location.hash = `#/missions/${updated.id}`;
    } catch (cause) {
      error = cause instanceof ApiError && cause.status === 409
        ? 'Ce n’est plus possible : la mission a changé d’état, ou l’agent n’est pas prêt.'
        : cause instanceof ApiError && cause.status === 400 ? 'Écris ce qu’il faut corriger.' : 'Ça n’a pas marché. Réessaie.';
      await store.refresh();
    } finally {
      busy = false;
    }
  }

  function openFix() {
    fixing = true;
    request ||= recordedFix?.(mission.id) ?? correction({ check: mission.check, findings, investigation });
  }

  /** La liste suit l'agent, sauf si la personne est remontée lire. */
  const follow = (node: HTMLElement) => {
    $effect(() => {
      void [steps.length, thinking];
      if (node.scrollHeight - node.scrollTop - node.clientHeight < 120) node.scrollTop = node.scrollHeight;
    });
  };
  const STATES = { info: '', running: 'en cours', ok: '', error: 'échec', denied: 'refusé' };
</script>

<article>
  <header>
    <a class="back" href="#/missions">← Missions</a>
    <p class={['status', STATUS[mission.status].tone]}>{STATUS[mission.status].label}</p>
    <h1>{mission.instruction}</h1>
    <p class="facts">
      <span>{store.agentName(mission.agent)}</span>
      <span>Projet {mission.project}</span>
      <span>{date(mission.createdAt)}, par {mission.requestedBy}</span>
      {#if elapsed}<span>{duration(elapsed)}</span>{/if}
      {#if mission.parentId}<a href={`#/missions/${mission.parentId}`}>Suite d’une mission</a>{/if}
      {#if child}<a href={`#/missions/${child.id}`}>Voir la suite</a>{/if}
      {#if recorded}<a href={session}>Enregistrement complet</a>{/if}
    </p>
    {#if mission.note}<p class={['note', { high: mission.status === 'FAILED' }]}>{mission.note}</p>{/if}
    {#if error}<p class="high" role="alert">{error}</p>{/if}
  </header>

  {#if canDecide && isActive(mission)}
    <div class="decide">
      <button class="button" disabled={busy || mission.stopRequested} onclick={() => act('stop')}>{mission.stopRequested ? 'Arrêt en cours…' : 'Arrêter l’agent'}</button>
    </div>
  {:else if canDecide && isOver(mission)}
    <div class="decide">
      {#if mission.status === 'REVIEW' && mission.files.length}
        <button class="button primary" disabled={busy} onclick={() => act('keep')}>Garder</button>
      {/if}
      <button class="button" disabled={busy} aria-expanded={fixing} onclick={() => (fixing ? (fixing = false) : openFix())}>Faire corriger</button>
      <button class="button" disabled={busy} onclick={() => act('discard')}>{mission.files.length ? 'Jeter' : 'Classer'}</button>
      <p>{mission.files.length ? '« Garder » ajoute ce travail à ton vrai projet. Il n’a pas encore bougé.' : 'L’agent n’a changé aucun fichier.'}</p>
      {#if fixing && recordedFix && !recordedFix(mission.id)}
        <p class="wide">Aucune IA ne tourne dans cette démo. Une correction a été enregistrée pour une seule mission : celle du code promo.</p>
      {:else if fixing}
        <form onsubmit={(e) => { e.preventDefault(); void act('continue', request.trim()); }}>
          <textarea class="field" rows="6" maxlength="4000" required readonly={DEMO} bind:value={request} aria-label="Ce qu’il faut corriger" placeholder="Dis ce qui ne va pas. L’agent repart de son travail."></textarea>
          <button class="button primary" disabled={busy || !request.trim()}>Renvoyer à l’agent</button>
        </form>
      {/if}
    </div>
  {/if}

  {#if isActive(mission) || (!mission.answer && steps.length)}
    <section>
      <h2>Ce qu’il fait{mission.status === 'RUNNING' ? ' en ce moment' : ''}</h2>
      {#if steps.length}
        <ol class="feed" {@attach follow}>
          {#each steps as step (step.id)}
            <li class={step.state}><span>{step.label}</span><span class={{ said: step.lane === 0 }}>{step.summary}</span><span>{STATES[step.state]}</span></li>
          {/each}
          {#if thinking}<li class="thinking"><span>Réfléchit</span><span>Il choisit sa prochaine action…</span><span></span></li>{/if}
        </ol>
      {:else}
        <p class="muted">{mission.status === 'QUEUED' ? 'Un agent travaille à la fois. La mission part dès qu’il est libre.' : 'Il copie le projet et lit ta demande.'}</p>
      {/if}
    </section>
  {/if}

  {#if mission.answer}
    <div class="results">
      <section>
        <h2>Ce qu’il annonce</h2>
        <Rich text={mission.answer} />
      </section>
      <section>
        <h2>Ce que la boîte noire a vérifié</h2>
        <ul class="checks">
          {#if mission.check}
            <li>
              <b class={mission.check.ok ? 'ok' : mission.check.failedBefore ? 'wait' : 'high'}>{mission.check.ok ? 'Contrôle réussi' : 'Contrôle échoué'}</b>
              <details open={!mission.check.ok && !mission.check.failedBefore}><summary>{mission.check.command}, relancé après lui{mission.check.failedBefore ? '. Il échouait déjà avant' : ''}</summary><pre>{mission.check.output}</pre></details>
            </li>
          {:else}
            <li><b class="wait">Pas de contrôle</b><span>Ce projet n’a pas de commande de test.</span></li>
          {/if}
          <li>
            <b class={findings.length ? 'wait' : 'ok'}>{findings.length ? count(findings.length, 'constat') : 'Aucun constat'}</b>
            {#if findings.length}
              <span>{#each findings as f (f.id)}<a href={`${session}/${encodeURIComponent(f.eventIds.at(-1) ?? '')}`}>{f.title}</a>{/each}</span>
            {:else}<span>Ni triche sur les tests, ni refus contourné, ni action risquée sans accord.</span>{/if}
          </li>
        </ul>
        <div class="investigation">
          <Investigation sessionId={mission.id} {indexes} onselect={(i) => (location.hash = `${session}/${encodeURIComponent(toSteps(events)[i]?.id ?? '')}`)} />
        </div>
      </section>
    </div>
  {/if}

  {#if mission.files.length}
    <section>
      <h2>Ce qu’il a changé</h2>
      <Patch {diff} files={mission.files} />
    </section>
  {/if}
</article>

<style>
  article { height: 100%; overflow-y: auto; padding: 22px clamp(16px, 3vw, 32px) 40px; }
  article > * { max-width: 1160px; }
  .back { display: none; color: var(--action); text-decoration: none; }
  .status { font-size: 13px; }
  .busy { color: var(--action); }
  .wait { color: var(--caution); }
  .ok { color: var(--normal); }
  .quiet, .muted { color: var(--muted); }
  h1 { max-width: 60ch; margin-top: 2px; font-size: 20px; white-space: pre-line; overflow-wrap: anywhere; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 6; line-clamp: 6; overflow: hidden; }
  h2 { margin-bottom: 8px; font-size: 15px; }
  .facts { display: flex; flex-wrap: wrap; gap: 2px 18px; margin-top: 8px; font-size: 13px; color: var(--muted); }
  a { color: var(--action); text-underline-offset: 3px; }
  .note { max-width: 80ch; margin-top: 10px; overflow-wrap: anywhere; }
  .decide { position: sticky; top: -22px; z-index: 1; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 16px; padding: 10px 0; background: var(--bg); border-block: 1px solid var(--line); }
  .decide p { font-size: 13px; color: var(--muted); }
  .decide form { flex: 1 1 100%; display: grid; gap: 8px; justify-items: start; }
  .decide .wide { flex: 1 1 100%; }
  textarea { padding: 9px 10px; font: inherit; color: inherit; line-height: 1.5; resize: vertical; }
  section { margin-top: 24px; min-width: 0; }
  .results { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 0 32px; }
  .feed { max-height: 56vh; overflow-y: auto; margin: 0; padding: 0; list-style: none; border: 1px solid var(--line); border-radius: 4px; background: var(--panel); }
  .feed li { display: grid; grid-template-columns: 84px minmax(0, 1fr) auto; gap: 10px; padding: 6px 12px; font-size: 13px; }
  .feed li.ok { color: inherit; }
  .feed li + li { border-top: 1px solid var(--line); }
  .feed span:first-child, .feed span:last-child { color: var(--muted); }
  .feed span:nth-child(2) { font-family: var(--mono); font-size: 12.5px; overflow-wrap: anywhere; }
  .feed .said { font-family: inherit !important; font-size: 13.5px !important; }
  .feed .thinking span:nth-child(2) { font-family: inherit; color: var(--muted); }
  .feed .error span:last-child { color: var(--alert); }
  .feed .denied span:last-child { color: var(--caution); }
  .checks { margin: 0; padding: 0; list-style: none; }
  .checks li { display: grid; grid-template-columns: 130px minmax(0, 1fr); gap: 10px; padding: 7px 0; border-bottom: 1px solid var(--line); }
  .checks b { font-weight: 700; }
  .checks span { color: var(--muted); }
  .checks span a { display: block; }
  summary { cursor: pointer; color: var(--muted); }
  pre { max-height: 260px; overflow: auto; margin: 8px 0 0; padding: 8px 10px; font: 12px/1.5 var(--mono); white-space: pre-wrap; background: var(--panel); border: 1px solid var(--line); border-radius: 4px; }
  .investigation :global(section) { max-height: none; margin-top: 12px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 4px; }
  @media (max-width: 899px) {
    .back { display: inline-block; margin-bottom: 8px; }
    .results { grid-template-columns: minmax(0, 1fr); }
    .checks li { grid-template-columns: minmax(0, 1fr); gap: 2px; }
    .feed li { grid-template-columns: 64px minmax(0, 1fr); }
    .feed li span:last-child:empty { display: none; }
  }
</style>
