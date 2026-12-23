<script lang="ts">
  import type { AgentEvent } from './api';
  import { toSteps } from './steps';

  let { title, subtitle, events }: { title: string; subtitle: string; events: AgentEvent[] } = $props();

  // null = on suit le direct. Sinon, nombre d'événements déjà rejoués.
  let cursor = $state<number | null>(null);
  let playing = $state(false);

  const position = $derived(cursor ?? events.length);
  const steps = $derived(toSteps(events.slice(0, position)));
  const failures = $derived(steps.filter((s) => s.state === 'error').length);

  $effect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      const next = (cursor ?? 0) + 1;
      if (next >= events.length) {
        cursor = null;
        playing = false;
      } else {
        cursor = next;
      }
    }, 450);
    return () => clearInterval(timer);
  });

  function togglePlay() {
    if (!playing && cursor === null) cursor = 0;
    playing = !playing;
  }

  function seek(value: number) {
    playing = false;
    cursor = value >= events.length ? null : value;
  }

  const time = new Intl.DateTimeFormat('fr-FR', { timeStyle: 'medium' });
  const duration = (ms: number) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);
  const pretty = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value, null, 2));
  const STATE = { info: '', running: 'sans résultat', ok: 'réussi', error: 'échec' };
</script>

<header>
  <h2>{title}</h2>
  <p>{subtitle} · {steps.length} étapes{failures ? ` · ${failures} en échec` : ''}</p>
</header>

<div class="replay">
  <button onclick={togglePlay} disabled={events.length === 0}>{playing ? 'Pause' : 'Rejouer'}</button>
  <input
    type="range"
    min="0"
    max={events.length}
    value={position}
    oninput={(e) => seek(e.currentTarget.valueAsNumber)}
    aria-label="Position dans la session"
  />
  <output>{position} / {events.length}</output>
</div>

<ol>
  {#each steps as step (step.id)}
    <li class={step.state}>
      <details>
        <summary>
          <time datetime={step.at}>{time.format(new Date(step.at))}</time>
          <span class="label">{step.label}</span>
          <span class="summary">{step.summary}</span>
          <span class="meta">
            {STATE[step.state]}{step.durationMs === null ? '' : ` · ${duration(step.durationMs)}`}
          </span>
        </summary>
        <h3>Contenu</h3>
        <pre>{pretty(step.request)}</pre>
        {#if step.result !== null}
          <h3>Résultat</h3>
          <pre>{pretty(step.result)}</pre>
        {/if}
      </details>
    </li>
  {/each}
</ol>

<style>
  h2 { margin: 0; font-size: 24px; }
  header p { margin: 2px 0 20px; color: var(--muted); }
  .replay { position: sticky; top: 0; z-index: 1; display: flex; align-items: center; gap: 16px; padding: 12px 0; background: var(--bg); }
  .replay input { flex: 1; min-width: 0; accent-color: var(--accent); }
  .replay output { color: var(--muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .replay button { min-width: 92px; padding: 7px 14px; border: 1px solid var(--line); border-radius: 8px; background: var(--panel); cursor: pointer; }
  .replay button:hover { border-color: var(--accent); }
  ol { list-style: none; margin: 8px 0 0; padding: 0; }
  li { border-bottom: 1px solid var(--line); }
  summary { display: grid; grid-template-columns: 76px 150px minmax(0, 1fr) auto; gap: 12px; align-items: baseline; padding: 10px 4px; cursor: pointer; }
  summary:hover { background: var(--panel); }
  time { color: var(--muted); font-size: 13px; font-variant-numeric: tabular-nums; }
  .label { font-weight: 600; }
  .info .label { font-weight: 400; color: var(--muted); }
  .summary { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .meta { font-size: 13px; color: var(--muted); white-space: nowrap; }
  .ok .meta { color: var(--ok); }
  .error .meta { color: var(--bad); }
  h3 { font-size: 13px; margin: 4px 0; color: var(--muted); font-weight: 600; }
  pre { margin: 0 0 14px; padding: 12px; max-height: 360px; overflow: auto; background: var(--panel); border: 1px solid var(--line); border-radius: 8px; font: 13px/1.5 var(--mono); white-space: pre-wrap; overflow-wrap: anywhere; }
  @media (max-width: 760px) {
    summary { grid-template-columns: 70px minmax(0, 1fr) auto; }
    .summary { grid-column: 1 / -1; }
  }
</style>
