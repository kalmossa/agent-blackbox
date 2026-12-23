<script lang="ts">
  import type { Finding } from './api';
  import { count, time } from './format';
  import { LANES, type Step } from './steps';

  let {
    steps, current, flags, onselect,
  }: {
    steps: Step[];
    current: number;
    flags: { index: number; finding: Finding }[];
    onselect: (index: number) => void;
  } = $props();

  const LANE_HEIGHT = 17;
  const HEIGHT = LANE_HEIGHT * LANES.length;

  let canvas = $state<HTMLCanvasElement>();
  let width = $state(0);
  let theme = $state(0);

  const step = $derived(steps[current]);
  const left = (index: number) => ((index + 0.5) / Math.max(1, steps.length)) * 100;

  $effect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const repaint = () => (theme += 1);
    media.addEventListener('change', repaint);
    return () => media.removeEventListener('change', repaint);
  });

  $effect(() => {
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || width === 0) return;
    void theme;
    const ratio = devicePixelRatio;
    canvas.width = width * ratio;
    canvas.height = HEIGHT * ratio;
    ctx.scale(ratio, ratio);

    // Une couleur calculée : le canvas ne comprend pas light-dark().
    const probe = getComputedStyle(canvas);
    const colors = { tick: probe.color, prompt: probe.borderTopColor, error: probe.borderRightColor, denied: probe.borderLeftColor };
    const slot = width / steps.length;
    const tick = Math.min(7, Math.max(1, slot * 0.72));

    const draw = (index: number, s: Step) => {
      const failed = s.state === 'error' || s.state === 'denied';
      const strong = failed || s.type === 'prompt';
      ctx.globalAlpha = strong ? 1 : 0.62;
      ctx.fillStyle = s.state === 'error' ? colors.error : s.state === 'denied' ? colors.denied : s.type === 'prompt' ? colors.prompt : colors.tick;
      const inset = strong ? 1 : 4;
      ctx.fillRect((index + 0.5) * slot - tick / 2, s.lane * LANE_HEIGHT + inset, Math.max(tick, strong ? 2 : 1), LANE_HEIGHT - 2 * inset);
    };
    // Les échecs en dernier : sur une longue session, ils ne doivent pas être recouverts.
    steps.forEach((s, i) => s.state !== 'error' && draw(i, s));
    steps.forEach((s, i) => s.state === 'error' && draw(i, s));
  });

  function seek(event: PointerEvent) {
    if (!canvas || event.buttons !== 1 || steps.length === 0) return;
    const box = canvas.getBoundingClientRect();
    const ratio = (event.clientX - box.left) / box.width;
    onselect(Math.min(steps.length - 1, Math.max(0, Math.floor(ratio * steps.length))));
  }

  function key(event: KeyboardEvent) {
    const moves: Record<string, number> = {
      ArrowLeft: current - 1, ArrowRight: current + 1, PageUp: current - 20, PageDown: current + 20,
      Home: 0, End: steps.length - 1,
    };
    const target = moves[event.key];
    if (target === undefined) return;
    event.preventDefault();
    onselect(Math.min(steps.length - 1, Math.max(0, target)));
  }
</script>

<div class="tape">
  <div class="lanes" aria-hidden="true">{#each LANES as lane (lane)}<span>{lane}</span>{/each}</div>
  <div class="track">
    <div class="flags">
      {#each flags as { index, finding } (finding.id)}
        <button
          class={finding.severity}
          style:left={`${left(index)}%`}
          title={finding.title}
          aria-label={`Constat : ${finding.title}, étape ${index + 1}`}
          onclick={() => onselect(index)}
        ></button>
      {/each}
    </div>
    <div
      class="plot"
      role="slider"
      tabindex="0"
      aria-label="Position dans la session"
      aria-valuemin={1}
      aria-valuemax={Math.max(1, steps.length)}
      aria-valuenow={current + 1}
      aria-valuetext={step ? `Étape ${current + 1}, ${step.label}` : ''}
      bind:clientWidth={width}
      onpointerdown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        seek(e);
      }}
      onpointermove={seek}
      onkeydown={key}
    >
      <canvas bind:this={canvas} style:height={`${HEIGHT}px`}></canvas>
      {#if step}<div class="cursor" style:left={`${left(current)}%`}></div>{/if}
    </div>
    <p class="scale">
      {#if step}
        <span>{time(steps[0]!.at)}</span>
        <span class="now">Étape {current + 1} sur {count(steps.length, 'étape').replace(/ étapes?$/, '')}</span>
        <span>{time(steps.at(-1)!.at)}</span>
      {/if}
    </p>
  </div>
</div>

<style>
  .tape { display: grid; grid-template-columns: 84px minmax(0, 1fr); }
  .lanes { display: grid; grid-auto-rows: 17px; padding-top: 17px; font-size: 11px; line-height: 17px; color: var(--muted); }
  .flags { position: relative; height: 16px; }
  .flags button { position: absolute; bottom: 1px; width: 14px; height: 13px; margin-left: -7px; padding: 0; border: 0; background: currentColor; clip-path: polygon(0 0, 100% 0, 50% 100%); }
  .flags button:hover { height: 16px; }
  .plot { position: relative; cursor: ew-resize; touch-action: pan-y; border-block: 1px solid var(--line); background: repeating-linear-gradient(var(--raised) 0 17px, var(--panel) 17px 34px); }
  /* Les bordures ne servent qu'à passer les couleurs au dessin. */
  canvas { display: block; width: 100%; color: var(--text); border: 0 solid; border-color: var(--action) var(--alert) var(--line) var(--caution); }
  .cursor { position: absolute; inset-block: -4px; width: 2px; margin-left: -1px; background: var(--action); pointer-events: none; }
  .scale { display: flex; justify-content: space-between; margin-top: 4px; font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
  .now { color: var(--text); }
  @media (max-width: 599px) {
    .tape { grid-template-columns: minmax(0, 1fr); }
    .lanes { display: none; }
  }
</style>
