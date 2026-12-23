<script lang="ts">
  import { duration, time } from './format';
  import type { Step } from './steps';

  let {
    steps, current, flagged, onselect,
  }: { steps: Step[]; current: number; flagged: Set<number>; onselect: (index: number) => void } = $props();

  const ROW = 32;
  const MARGIN = 10;
  const FILTERS = [
    ['all', 'Toutes les étapes'], ['talk', 'Échanges'], ['errors', 'Échecs et refus'], ['risks', 'Actions sensibles'], ['flags', 'Constats'],
  ] as const;

  let filter = $state<(typeof FILTERS)[number][0]>('all');
  let query = $state('');
  let box = $state<HTMLElement>();
  let top = $state(0);
  let height = $state(600);

  const keep = $derived.by(() => {
    const words = query.trim().toLowerCase();
    return (step: Step, index: number) =>
      (filter === 'all' ||
        (filter === 'talk' && step.lane === 0) ||
        (filter === 'errors' && (step.state === 'error' || step.state === 'denied')) ||
        (filter === 'risks' && step.risks.length > 0) ||
        (filter === 'flags' && flagged.has(index))) &&
      (words === '' || `${step.label} ${step.summary}`.toLowerCase().includes(words));
  });
  const rows = $derived(steps.map((step, index) => ({ step, index })).filter(({ step, index }) => keep(step, index)));
  const first = $derived(Math.max(0, Math.floor(top / ROW) - MARGIN));
  // Seules les lignes visibles existent dans la page : une session peut en compter des milliers.
  const visible = $derived(rows.slice(first, Math.ceil((top + height) / ROW) + MARGIN));
  const position = $derived(rows.findIndex((r) => r.index === current));

  $effect(() => {
    if (!box || position < 0) return;
    const y = position * ROW;
    if (y < box.scrollTop) box.scrollTop = Math.max(0, y - box.clientHeight / 3);
    else if (y + ROW > box.scrollTop + box.clientHeight) box.scrollTop = y - (box.clientHeight * 2) / 3;
  });

  function key(event: KeyboardEvent) {
    const move = { ArrowDown: 1, ArrowUp: -1, PageDown: 15, PageUp: -15 }[event.key];
    if (!move || rows.length === 0) return;
    event.preventDefault();
    onselect(rows[Math.min(rows.length - 1, Math.max(0, position + move))]!.index);
  }

  const STATES = { info: '', running: 'sans résultat', ok: '', error: 'échec', denied: 'refusé' };
</script>

<section>
  <div class="tools">
    <select class="field" aria-label="Filtrer les étapes" bind:value={filter}>
      {#each FILTERS as [value, label] (value)}<option {value}>{label}</option>{/each}
    </select>
    <input class="field" type="search" placeholder="Chercher dans les étapes" aria-label="Chercher dans les étapes" bind:value={query} />
  </div>
  <div
    class="rows"
    role="listbox"
    tabindex="0"
    aria-label="Étapes de la session"
    aria-activedescendant={position < 0 ? undefined : `step-${current}`}
    bind:this={box}
    bind:clientHeight={height}
    onscroll={(e) => (top = e.currentTarget.scrollTop)}
    onkeydown={key}
  >
    <div style:height={`${rows.length * ROW}px`} style:padding-top={`${first * ROW}px`}>
      {#each visible as { step, index } (step.id)}
        <!-- svelte-ignore a11y_click_events_have_key_events (le clavier est géré par la liste) -->
        <div
          id={`step-${index}`}
          role="option"
          tabindex="-1"
          aria-selected={index === current}
          class={['row', step.state, { prompt: step.type === 'prompt' }]}
          onclick={() => onselect(index)}
        >
          <time>{time(step.at)}</time>
          <span class="label">{step.label}</span>
          <span class="summary">{step.summary}</span>
          <span class="meta">
            {#if flagged.has(index)}<i class="medium" title="Constat">▲</i>{/if}
            {#if step.risks.length}<i class="medium" title="Action sensible">●</i>{/if}
            {STATES[step.state] || (step.durationMs === null ? '' : duration(step.durationMs))}
          </span>
        </div>
      {/each}
    </div>
    {#if rows.length === 0}<p>Aucune étape ne correspond.</p>{/if}
  </div>
</section>

<style>
  section { min-height: 0; display: flex; flex-direction: column; }
  .tools { display: grid; grid-template-columns: 170px minmax(0, 1fr); gap: 8px; padding: 10px 12px; }
  .rows { flex: 1; min-height: 0; overflow-y: auto; border-top: 1px solid var(--line); overflow-anchor: none; }
  .rows:focus-visible { outline-offset: -2px; }
  .rows > p { padding: 16px; color: var(--muted); }
  .row { display: grid; grid-template-columns: 68px 92px minmax(0, 1fr) auto; gap: 10px; align-items: center; height: 32px; padding: 0 12px; cursor: pointer; }
  .row:hover { background: var(--panel); }
  .row[aria-selected='true'] { background: var(--raised); box-shadow: inset 3px 0 var(--action); }
  time { font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
  .label, .summary { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .label { font-size: 13px; color: var(--muted); }
  .summary { font: 12.5px/1.4 var(--mono); }
  .info .summary { font-family: inherit; font-size: 13.5px; }
  .prompt .label, .prompt .summary { font-weight: 700; color: var(--text); }
  .meta { font-size: 12px; color: var(--muted); white-space: nowrap; font-variant-numeric: tabular-nums; }
  .meta i { font-style: normal; margin-right: 4px; }
  .error .label, .error .meta { color: var(--alert); }
  .denied .label, .denied .meta { color: var(--caution); }
  @media (max-width: 899px) {
    .tools { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
    .row { grid-template-columns: 76px minmax(0, 1fr) auto; }
    time { display: none; }
  }
</style>
