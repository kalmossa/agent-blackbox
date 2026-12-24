<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import {
    type AgentEvent, checkIntegrity, type Finding, type Integrity, listEvents, listFindings, type Session,
  } from './api';
  import { correction } from './correction';
  import { DEMO, Tamper } from './demo';
  import { count, date, duration, place, short } from './format';
  import Investigation from './Investigation.svelte';
  import { store } from './state.svelte';
  import StepDetail from './StepDetail.svelte';
  import StepList from './StepList.svelte';
  import { indexByEvent, toSteps } from './steps';
  import Tape from './Tape.svelte';

  let { session, target }: { session: Session; target: string | null } = $props();

  const PLAY_MS = 700;
  const SEVERITY = { high: 'Alerte', medium: 'Attention', low: 'À noter' };

  let events = $state.raw<AgentEvent[]>([]);
  let findings = $state.raw<Finding[]>([]);
  let integrity = $state<Integrity>();
  let loaded = $state(false);
  let failed = $state(false);
  /** null = on suit la fin de la session. */
  let selected = $state<number | null>(null);
  let playing = $state(false);

  const steps = $derived(toSteps(events));
  const indexes = $derived(indexByEvent(steps));
  const current = $derived(Math.min(selected ?? steps.length - 1, steps.length - 1));
  const step = $derived(steps[current]);
  const located = $derived(
    findings.map((finding) => ({
      finding,
      indexes: finding.eventIds.flatMap((id) => indexes.get(id) ?? []).sort((a, b) => a - b),
    })),
  );
  const flags = $derived(located.flatMap(({ finding, indexes: at }) => (at.length ? [{ index: at.at(-1)!, finding }] : [])));
  const investigation = $derived(store.investigations.find((i) => i.sessionId === session.id));
  /** Vide si rien n'est à reprendre. Une mission se corrige depuis sa propre page, la démo ne rejoue que ses exemples. */
  const fix = $derived(DEMO || store.missions.some((m) => m.id === session.id) ? '' : correction({ findings, investigation }));
  const flagged = $derived(new Set(located.flatMap((l) => l.indexes)));

  function merge<T extends { id: string }>(known: T[], added: T[]): T[] {
    const ids = new Set(known.map((k) => k.id));
    const fresh = added.filter((a) => !ids.has(a.id));
    return fresh.length ? [...known, ...fresh] : known;
  }

  async function load() {
    try {
      const [e, f] = await Promise.all([listEvents(session.id), listFindings(session.id)]);
      // Garde ce que le direct a livré pendant le chargement.
      events = merge(e, events);
      findings = merge(f, findings);
      failed = false;
      if (!integrity) void verify();
      if (!loaded) {
        loaded = true;
        selected = start();
      }
    } catch {
      failed = true;
    }
  }

  /** L'étape demandée par l'adresse, sinon le premier constat, sinon le début. En direct : la fin. */
  function start(): number | null {
    const asked = target === null ? undefined : indexes.get(target);
    if (asked !== undefined) return asked;
    if (session.status === 'ACTIVE') return null;
    return flags[0]?.index ?? 0;
  }

  async function verify() {
    integrity = undefined;
    integrity = await checkIntegrity(session.id).catch(() => undefined);
  }

  // Une session suivie en direct est recontrôlée en entier quand elle se termine.
  $effect(() => {
    if (session.status === 'ENDED' && untrack(() => loaded)) void verify();
  });

  /** Démo : montre l'étape réécrite, puis refait le contrôle. */
  let rewrites = $state(0);
  function forged(event: AgentEvent | null) {
    rewrites++;
    const at = event ? indexes.get(event.id) : undefined;
    if (at !== undefined) select(at);
    void verify();
  }

  onMount(() => {
    void load();
    return store.watch((e, f) => {
      const mine = <T extends { sessionId: string }>(items: T[]) => items.filter((i) => i.sessionId === session.id);
      events = merge(events, mine(e));
      findings = merge(findings, mine(f));
    });
  });

  // Après une coupure du direct, on recharge ce qui a pu manquer.
  let wasConnected = store.connected;
  $effect(() => {
    if (store.connected && !wasConnected) void load();
    wasConnected = store.connected;
  });

  function select(index: number) {
    playing = false;
    selected = index === steps.length - 1 && session.status === 'ACTIVE' ? null : index;
    const id = steps[index]?.id;
    if (id) history.replaceState(null, '', `#/s/${encodeURIComponent(session.id)}/${encodeURIComponent(id)}`);
  }

  $effect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      if (current >= steps.length - 1) playing = false;
      else selected = current + 1;
    }, PLAY_MS);
    return () => clearInterval(timer);
  });

  function play() {
    if (!playing && current >= steps.length - 1) selected = 0;
    playing = !playing;
  }
</script>

<article>
  <header>
    <a class="back" href="#/sessions">← Sessions</a>
    <h1 title={session.title}>{session.title ?? 'Session sans consigne'}</h1>
    <p class="facts">
      <span>{place(session)}</span>
      <span>{date(session.startedAt)}, {duration(Date.parse(session.lastEventAt) - Date.parse(session.startedAt))}</span>
      {#if session.model}<span>{session.model}</span>{/if}
      {#if session.outputTokens}<span>{short(session.outputTokens)} jetons écrits</span>{/if}
      <span class={{ high: session.errorCount > 0 }}>{count(session.errorCount, 'échec')}</span>
      <span>{session.source === 'IMPORT' ? 'Importée' : session.status === 'ACTIVE' ? 'En cours' : 'Enregistrée en direct'}</span>
      {#if integrity}
        <button class={['seal', integrity.valid ? 'ok' : 'high']} onclick={verify} title="Vérifier à nouveau">
          {integrity.valid
            ? `Enregistrement intact, ${count(integrity.checked, 'événement vérifié', 'événements vérifiés')}`
            : `Enregistrement altéré après ${count(integrity.checked, 'événement')}`}
        </button>
      {/if}
      {#if Tamper}<Tamper sessionId={session.id} possible={session.errorCount > 0} onchange={forged} />{/if}
    </p>
  </header>

  {#if failed}<p class="notice high" role="alert">Impossible de charger cette session. <button class="button" onclick={load}>Réessayer</button></p>{/if}

  {#if loaded}
    <div class="recorder">
      <Tape {steps} {current} {flags} onselect={select} />
      <button class="button play" onclick={play} disabled={steps.length < 2}>{playing ? 'Pause' : 'Rejouer'}</button>
    </div>

    {#if located.length}
      <ul class="findings" aria-label="Constats">
        {#each located as { finding, indexes: at } (finding.id)}
          <li>
            <button onclick={() => at.length && select(at.at(-1)!)}>
              <b class={finding.severity}>{SEVERITY[finding.severity]}</b>
              <span>{finding.title}</span>
              <span class="where">{at.length ? `étape${at.length > 1 ? 's' : ''} ${at.slice(0, 4).map((i) => i + 1).join(', ')}${at.length > 4 ? '…' : ''}` : ''}</span>
            </button>
          </li>
        {/each}
      </ul>
    {/if}

    <Investigation sessionId={session.id} {indexes} onselect={select} />
    {#if fix}
      <p class="fix"><a class="button" href="#/missions" onclick={() => (store.draft = `Un autre agent a travaillé sur « ${session.title ?? ''} ».\n\n${fix}`)}>Confier la correction à un agent</a></p>
    {/if}

    <div class="split">
      <StepList {steps} {current} {flagged} onselect={select} />
      {#if step}
        {#key rewrites}
          <StepDetail
            {step}
            number={current + 1}
            findings={located.filter((l) => l.indexes.includes(current))}
            onselect={select}
          />
        {/key}
      {/if}
    </div>
  {/if}
</article>

<style>
  article { height: 100%; display: flex; flex-direction: column; }
  header { padding: 16px 16px 10px; }
  .back { display: none; color: var(--action); text-decoration: none; }
  h1 { font-size: 19px; overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow-wrap: anywhere; }
  .facts { display: flex; flex-wrap: wrap; gap: 2px 18px; margin-top: 6px; font-size: 13px; color: var(--muted); }
  .facts .high { color: var(--alert); }
  .seal { padding: 0; border: 0; background: none; text-decoration: underline dotted; text-underline-offset: 3px; }
  .seal.ok { color: var(--normal); }
  .seal.high { color: var(--alert); font-weight: 700; }
  .notice { padding: 10px 16px; }
  .recorder { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 16px; padding: 4px 16px 10px; }
  .play { align-self: center; min-width: 88px; }
  .fix { padding: 0 16px 10px; background: var(--panel); }
  .fix a { display: inline-flex; align-items: center; color: inherit; text-decoration: none; }
  .findings { flex: none; max-height: 122px; overflow-y: auto; margin: 0; padding: 0; list-style: none; border-top: 1px solid var(--line); background: var(--panel); }
  .findings button { width: 100%; display: grid; grid-template-columns: 78px minmax(0, 1fr) auto; gap: 10px; padding: 6px 16px; border: 0; background: none; text-align: left; }
  .findings button:hover { background: var(--raised); }
  .findings button:focus-visible { outline-offset: -2px; }
  .findings b { font-weight: 700; }
  .where { font-size: 12px; color: var(--muted); align-self: center; }
  .split { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 11fr) minmax(0, 9fr); border-top: 1px solid var(--line); }
  @media (max-width: 1199px) and (min-width: 900px) { .split { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); } }
  @media (max-width: 899px) {
    .back { display: inline-block; margin-bottom: 8px; }
    .recorder { grid-template-columns: minmax(0, 1fr); gap: 8px; }
    .play { justify-self: start; }
    article { overflow-y: auto; }
    .findings { max-height: none; }
    .split { flex: none; grid-template-columns: minmax(0, 1fr); grid-template-rows: 46vh auto; }
  }
</style>
