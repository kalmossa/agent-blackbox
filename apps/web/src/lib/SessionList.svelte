<script lang="ts">
  import { count, date, place } from './format';
  import { store } from './state.svelte';

  let { selected }: { selected: string | null } = $props();
  let query = $state('');
  let flagged = $state(false);

  const shown = $derived(
    store.sessions.filter(
      (s) =>
        (!flagged || s.findingCount > 0) &&
        `${s.title ?? ''} ${s.cwd ?? ''} ${s.agent}`.toLowerCase().includes(query.trim().toLowerCase()),
    ),
  );
</script>

<aside>
  <div class="tools">
    <input class="field" type="search" placeholder="Chercher une session" aria-label="Chercher une session" bind:value={query} />
    <label><input type="checkbox" bind:checked={flagged} /> Avec constats seulement</label>
  </div>
  <ul>
    {#each shown as s (s.id)}
      <li>
        <a href={`#/s/${encodeURIComponent(s.id)}`} aria-current={s.id === selected ? 'true' : undefined}>
          <span class="title">{s.title ?? 'Sans consigne'}</span>
          <span class="meta">
            {#if s.status === 'ACTIVE'}<i class="on" title="Session en cours"></i>{/if}
            {place(s)} · {date(s.lastEventAt)}
          </span>
          <span class="meta">
            {count(s.eventCount, 'événement')}
            {#if s.findingCount}<b>▲ {count(s.findingCount, 'constat')}</b>{/if}
          </span>
        </a>
      </li>
    {:else}
      {#if store.loaded}<li class="none">Aucune session ne correspond.</li>{/if}
    {/each}
  </ul>
</aside>

<style>
  aside { min-height: 0; display: flex; flex-direction: column; background: var(--panel); border-right: 1px solid var(--line); }
  .tools { display: grid; gap: 8px; padding: 12px; border-bottom: 1px solid var(--line); }
  label { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--muted); }
  label input { accent-color: var(--action); }
  ul { flex: 1; overflow-y: auto; margin: 0; padding: 0; list-style: none; }
  a { display: grid; gap: 2px; padding: 11px 12px; border-bottom: 1px solid var(--line); color: inherit; text-decoration: none; }
  a:hover { background: var(--raised); }
  a[aria-current] { background: var(--raised); box-shadow: inset 3px 0 var(--action); }
  a:focus-visible { outline-offset: -2px; }
  .title { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; line-height: 1.35; }
  .meta { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--muted); }
  .meta b { margin-left: auto; font-weight: 400; color: var(--caution); }
  .on { width: 8px; height: 8px; border-radius: 50%; background: var(--normal); }
  .none { padding: 16px 12px; color: var(--muted); }
</style>
