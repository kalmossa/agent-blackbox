<script lang="ts">
  import { onMount } from 'svelte';
  import { listEvents, listSessions, subscribe, type AgentEvent, type Session } from './lib/api';
  import Timeline from './lib/Timeline.svelte';

  let sessions = $state<Session[]>([]);
  let selected = $state<string | null>(null);
  let events = $state<AgentEvent[]>([]);
  let connected = $state(false);
  let loaded = $state(false);
  let error = $state('');

  const current = $derived(sessions.find((s) => s.id === selected));
  const folder = (cwd: string | null) => cwd?.split(/[\\/]/).filter(Boolean).at(-1) ?? 'Sans dossier';
  const date = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' });

  async function refresh() {
    try {
      sessions = await listSessions();
      loaded = true;
      error = '';
      if (!selected && sessions[0]) await open(sessions[0].id);
    } catch {
      error = 'API injoignable. Vérifie que Docker et `npm run dev:api` tournent.';
    }
  }

  async function open(id: string) {
    if (selected !== id) events = [];
    selected = id;
    const fetched = await listEvents(id);
    if (selected !== id) return; // l'utilisateur a changé de session entre-temps
    // Garde ce que le direct a livré pendant le chargement.
    const known = new Set(fetched.map((e) => e.id));
    events = [...fetched, ...events.filter((e) => !known.has(e.id))];
  }

  function receive(event: AgentEvent) {
    if (event.sessionId === selected && !events.some((e) => e.id === event.id)) {
      events = [...events, event];
    }
    const session = sessions.find((s) => s.id === event.sessionId);
    if (!session) return void refresh();
    session.eventCount += 1;
    session.lastEventAt = event.occurredAt;
    session.status = event.type === 'session_end' ? 'ENDED' : 'ACTIVE';
  }

  onMount(() => {
    void refresh();
    return subscribe(
      receive,
      () => {
        connected = true;
        void refresh();
        if (selected) void open(selected);
      },
      () => (connected = false),
    );
  });
</script>

<div class="app">
  <aside>
    <header>
      <h1>Boîte noire</h1>
      <span class={['live', { on: connected }]}>{connected ? 'En direct' : 'Déconnecté'}</span>
    </header>
    <nav aria-label="Sessions">
      {#each sessions as session (session.id)}
        <button
          class="session"
          aria-current={session.id === selected}
          onclick={() => open(session.id)}
        >
          <strong>{folder(session.cwd)}</strong>
          <span>{date.format(new Date(session.startedAt))}</span>
          <span>
            {session.eventCount} événements · {session.status === 'ACTIVE' ? 'ouverte' : 'terminée'}
          </span>
        </button>
      {/each}
    </nav>
  </aside>

  <main>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    {#if current}
      {#key current.id}
        <Timeline title={folder(current.cwd)} subtitle={current.agent} {events} />
      {/key}
    {:else if loaded}
      <section class="empty">
        <h2>Aucune session enregistrée</h2>
        <p>Branche le capteur sur un projet, puis lance Claude Code dedans :</p>
        <code>node scripts/hook-settings.mjs</code>
      </section>
    {/if}
  </main>
</div>

<style>
  .app { display: grid; grid-template-columns: 280px minmax(0, 1fr); min-height: 100vh; }
  aside { background: var(--panel); border-right: 1px solid var(--line); height: 100vh; position: sticky; top: 0; overflow-y: auto; }
  header { display: flex; align-items: center; justify-content: space-between; padding: 20px 16px 12px; }
  h1 { font-size: 18px; margin: 0; }
  .live { font-size: 12px; color: var(--muted); }
  .live::before { content: ''; display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: var(--muted); margin-right: 6px; }
  .live.on::before { background: var(--ok); }
  nav { display: grid; gap: 4px; padding: 8px; }
  .session { display: grid; text-align: left; padding: 10px 12px; border: 0; border-radius: 8px; background: none; cursor: pointer; }
  .session span { font-size: 13px; color: var(--muted); }
  .session:hover { background: var(--bg); }
  .session[aria-current='true'] { background: var(--bg); box-shadow: inset 0 0 0 1px var(--line); }
  main { padding: 28px clamp(16px, 4vw, 48px); }
  .error { color: var(--bad); }
  .empty { max-width: 48ch; margin-top: 12vh; }
  .empty code { font-family: var(--mono); background: var(--panel); border: 1px solid var(--line); border-radius: 6px; padding: 8px 12px; display: inline-block; }
  @media (max-width: 760px) {
    .app { grid-template-columns: minmax(0, 1fr); }
    aside { position: static; height: auto; max-height: 40vh; border-right: 0; border-bottom: 1px solid var(--line); }
  }
</style>
