<script lang="ts">
  import { date } from './format';
  import { STATUS } from './missions';
  import { store } from './state.svelte';

  let { selected }: { selected: string | null } = $props();
</script>

<aside>
  <div class="tools"><a class="button primary" href="#/missions" aria-current={selected === null ? 'page' : undefined}>Nouvelle mission</a></div>
  <ul>
    {#each store.missions as m (m.id)}
      <li>
        <a href={`#/missions/${m.id}`} aria-current={m.id === selected ? 'true' : undefined}>
          <span class="title">{m.instruction}</span>
          <span class="meta"><b class={STATUS[m.status].tone}>{STATUS[m.status].label}</b></span>
          <span class="meta">{store.agentName(m.agent)} · {m.project} · {date(m.createdAt)}</span>
        </a>
      </li>
    {:else}
      {#if store.loaded}<li class="none">Tes missions apparaîtront ici.</li>{/if}
    {/each}
  </ul>
</aside>

<style>
  aside { min-height: 0; display: flex; flex-direction: column; background: var(--panel); border-right: 1px solid var(--line); }
  .tools { padding: 12px; border-bottom: 1px solid var(--line); }
  .tools a { display: grid; place-items: center; text-decoration: none; }
  ul { flex: 1; overflow-y: auto; margin: 0; padding: 0; list-style: none; }
  li a { display: grid; gap: 2px; padding: 11px 12px; border-bottom: 1px solid var(--line); color: inherit; text-decoration: none; }
  li a:hover { background: var(--raised); }
  li a[aria-current] { background: var(--raised); box-shadow: inset 3px 0 var(--action); }
  li a:focus-visible { outline-offset: -2px; }
  .title { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; line-height: 1.35; }
  .meta { font-size: 12px; color: var(--muted); }
  .meta b { font-weight: 400; }
  .busy { color: var(--action); }
  .wait { color: var(--caution); }
  .ok { color: var(--normal); }
  .none { padding: 16px 12px; color: var(--muted); }
</style>
