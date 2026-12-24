<script lang="ts">
  import type { MissionFile } from './api';
  import { parsePatch } from './patch';

  let { diff, files }: { diff: string; files: MissionFile[] } = $props();
  const OPEN = 4;
  const patches = $derived(new Map(parsePatch(diff).map((f) => [f.path, f.lines])));
</script>

{#each files as file, i (file.path)}
  <details open={i < OPEN}>
    <summary><span>{file.path}</span> <b class="added">+{file.added}</b> <b class="removed">−{file.removed}</b></summary>
    <div class="code">
      {#each patches.get(file.path) ?? [] as line, j (j)}
        <div class={{ added: line.kind === '+', removed: line.kind === '-', hunk: line.kind === '@' }}>{line.kind === '@' ? `⋯ ${line.text}` : `${line.kind} ${line.text}`}</div>
      {:else}
        <div class="hunk">Contenu non affiché.</div>
      {/each}
    </div>
  </details>
{/each}

<style>
  details { border: 1px solid var(--line); border-radius: 4px; overflow: hidden; }
  details + details { margin-top: 8px; }
  summary { display: flex; gap: 10px; padding: 7px 10px; cursor: pointer; background: var(--raised); font: 12.5px/1.5 var(--mono); }
  summary span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  summary b { font-weight: 400; }
  .code { overflow-x: auto; padding: 6px 0; font: 12.5px/1.6 var(--mono); }
  .code div { min-width: max-content; padding: 0 10px; white-space: pre; }
  .added { color: var(--normal); }
  .removed { color: var(--alert); }
  .code .added { background: color-mix(in srgb, var(--normal) 12%, transparent); }
  .code .removed { background: color-mix(in srgb, var(--alert) 12%, transparent); }
  .hunk { color: var(--muted); }
</style>
