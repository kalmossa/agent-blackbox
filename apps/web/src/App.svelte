<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import Account from './lib/Account.svelte';
  import Agents from './lib/Agents.svelte';
  import ApprovalCard from './lib/ApprovalCard.svelte';
  import Approvals from './lib/Approvals.svelte';
  import Audit from './lib/Audit.svelte';
  import Login from './lib/Login.svelte';
  import Missions from './lib/Missions.svelte';
  import Rules from './lib/Rules.svelte';
  import SessionList from './lib/SessionList.svelte';
  import SessionView from './lib/SessionView.svelte';
  import { DEMO, Guide } from './lib/demo';
  import { store } from './lib/state.svelte';

  // Adresses : #/missions/<mission>, #/agents, #/sessions, #/s/<session>/<événement>, #/validations, #/regles, #/acces, #/compte
  let hash = $state(location.hash);
  const route = $derived(hash.replace(/^#\//, '').split('/').map(decodeURIComponent));
  const page = $derived(route[0] === 's' ? 'sessions' : ['agents', 'sessions', 'validations', 'regles', 'acces', 'compte'].includes(route[0]!) ? route[0] : 'missions');
  const operator = $derived(store.user?.role === 'OPERATOR');
  const sessionId = $derived(route[0] === 's' ? (route[1] ?? null) : null);
  const session = $derived(store.sessions.find((s) => s.id === sessionId));
  const waiting = $derived(store.pending.length);
  const toDecide = $derived(store.missions.filter((m) => m.status === 'REVIEW').length);

  onMount(() => void store.resume());

  $effect(() => {
    if (store.user) return untrack(() => store.start());
  });

  $effect(() => {
    document.title = waiting > 0 ? `(${waiting}) Boîte noire` : 'Boîte noire';
  });

  // Sur grand écran, la première session s'ouvre d'elle-même. Sur téléphone, on montre la liste.
  $effect(() => {
    const first = store.sessions[0];
    if (page === 'sessions' && !sessionId && first && matchMedia('(min-width: 900px)').matches) {
      location.replace(`#/s/${encodeURIComponent(first.id)}`);
    }
  });
</script>

{#snippet approval()}
  {#if waiting}
    <div class="waiting"><ApprovalCard approval={store.pending[0]!} /></div>
  {/if}
{/snippet}

<svelte:window onhashchange={() => (hash = location.hash)} />

<div class="app">
  {#if store.user}
  <header class="bar">
    <a class="logo" href="#/">
      <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
        <rect width="20" height="20" rx="3" fill="var(--brand)" />
        <path d="M3 10h3l2-5 3 10 2-5h4" fill="none" stroke="#fff" stroke-width="1.8" stroke-linejoin="round" />
      </svg>
      Boîte noire
    </a>
    <nav aria-label="Pages">
      <a href="#/missions" aria-current={page === 'missions' ? 'page' : undefined}>
        Missions{#if toDecide}<b class="badge">{toDecide}</b>{/if}
      </a>
      <a href="#/agents" aria-current={page === 'agents' ? 'page' : undefined}>Agents</a>
      <a href="#/sessions" aria-current={page === 'sessions' ? 'page' : undefined}>Sessions</a>
      <a href="#/validations" aria-current={page === 'validations' ? 'page' : undefined}>
        Validations{#if waiting}<b class="badge">{waiting}</b>{/if}
      </a>
      <a href="#/regles" aria-current={page === 'regles' ? 'page' : undefined}>Règles</a>
      {#if operator}<a href="#/acces" aria-current={page === 'acces' ? 'page' : undefined}>Accès</a>{/if}
    </nav>
    <span class={['live', { on: store.connected }]}>{store.connected ? 'En direct' : 'Hors ligne'}</span>
    {#if !DEMO}
    <a class="account" href="#/compte" aria-current={page === 'compte' ? 'page' : undefined} aria-label={`Compte de ${store.user.name}`}>
      <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
        <circle cx="10" cy="6.5" r="3.5" fill="currentColor" /><path d="M3 18a7 7 0 0 1 14 0z" fill="currentColor" />
      </svg>
      <span>{store.user.name}</span>
    </a>
    {/if}
  </header>
  {#if Guide}<Guide />{/if}
  {/if}

  {#if store.user?.totpMissing && page !== 'compte'}
    <p class="error">Active la double authentification pour pouvoir répondre aux agents. <a href="#/compte">L’activer</a></p>
  {/if}
  {#if store.error}<p class="error" role="alert">{store.error}</p>{/if}

  {#if !store.user}
    {#if store.user === null}<Login />{/if}
  {:else if page === 'acces' && operator}
    <Audit />
  {:else if page === 'compte'}
    <Account />
  {:else if page === 'agents'}
    <Agents />
  {:else if page === 'validations'}
    <Approvals />
  {:else if page === 'regles'}
    <Rules />
  {:else if page === 'missions'}
    {@render approval()}
    <Missions id={route[1] || null} />
  {:else}
    {@render approval()}
    <div class={['sessions', { opened: sessionId !== null }]}>
      <SessionList selected={sessionId} />
      <main>
        {#if session}
          {#key session.id}<SessionView {session} target={route[2] ?? null} />{/key}
        {:else if store.loaded && store.sessions.length === 0}
          <section class="empty">
            <h1>Aucune session enregistrée</h1>
            <p>Importe des sessions Claude Code déjà faites :</p>
            <code>npm run import -- ~/.claude/projects/mon-projet</code>
            <p>Ou enregistre les prochaines en direct, avec les hooks donnés par :</p>
            <code>npm run hooks</code>
            <p>Pour voir l’outil sans rien brancher :</p>
            <code>npm run demo</code>
          </section>
        {:else if store.loaded && sessionId}
          <section class="empty"><h1>Cette session n’existe pas</h1><a href="#/sessions">Voir les sessions</a></section>
        {/if}
      </main>
    </div>
  {/if}
</div>

<style>
  .app { height: 100%; display: flex; flex-direction: column; }
  .bar { display: flex; align-items: stretch; gap: 28px; height: 48px; flex: none; padding: 0 16px; background: var(--panel); border-bottom: 1px solid var(--line); }
  .bar a { display: flex; align-items: center; gap: 8px; color: inherit; text-decoration: none; }
  .logo { font-weight: 700; }
  nav { display: flex; gap: 20px; }
  nav a { color: var(--muted); border-block: 2px solid transparent; }
  nav a:hover { color: var(--text); }
  nav a[aria-current] { color: var(--text); border-bottom-color: var(--action); }
  .badge { min-width: 18px; padding: 0 5px; border-radius: 9px; background: var(--caution); color: var(--bg); font-size: 12px; line-height: 18px; text-align: center; }
  .live { margin-left: auto; align-self: center; font-size: 12px; color: var(--muted); white-space: nowrap; }
  .live::before { content: ''; display: inline-block; width: 8px; height: 8px; margin-right: 6px; border-radius: 50%; border: 1px solid var(--muted); }
  .live.on::before { background: var(--normal); border-color: var(--normal); }
  .account { flex: none; font-size: 13px; }
  .account svg { display: none; }
  .account:hover, .account[aria-current] { text-decoration: underline; text-underline-offset: 4px; }
  .error { padding: 10px 16px; color: var(--alert); background: var(--panel); border-bottom: 1px solid var(--line); }
  .waiting { padding: 12px 16px 0; }
  .sessions { flex: 1; min-height: 0; display: grid; grid-template-columns: 288px minmax(0, 1fr); }
  main { min-width: 0; min-height: 0; }
  .empty { max-width: 56ch; margin: 12vh auto 0; padding: 0 16px; display: grid; gap: 10px; }
  .empty h1 { font-size: 20px; margin-bottom: 6px; }
  .empty code { font-family: var(--mono); padding: 8px 12px; background: var(--panel); border: 1px solid var(--line); border-radius: 4px; overflow-x: auto; }
  .empty a { color: var(--action); }
  @media (max-width: 899px) {
    .bar { gap: 16px; padding: 0 12px; }
    nav { gap: 14px; }
    .live { font-size: 0; }
    .live::before { margin: 0; }
    .sessions { grid-template-columns: minmax(0, 1fr); }
    .sessions.opened > :global(aside), .sessions:not(.opened) > main { display: none; }
  }
  @media (max-width: 599px) {
    .account svg { display: block; }
    .account span { display: none; }
  }
  @media (max-width: 420px) { .logo { font-size: 0; gap: 0; } }
</style>
