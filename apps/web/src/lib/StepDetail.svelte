<script lang="ts">
  import { type EventContent, type Finding, getEvent } from './api';
  import { diff } from './diff';
  import { duration, time } from './format';
  import { rich } from './rich';
  import { store } from './state.svelte';
  import type { Step } from './steps';

  let {
    step, number, findings, onselect,
  }: {
    step: Step;
    number: number;
    findings: { finding: Finding; indexes: number[] }[];
    onselect: (index: number) => void;
  } = $props();

  const WAIT_MS = 90; // laisse défiler le ruban sans demander chaque étape
  const MAX_CHARS = 20_000;

  let request = $state.raw<EventContent>();
  let result = $state.raw<EventContent>();
  let failed = $state(false);
  let whole = $state(false);

  $effect(() => {
    const { id, resultId } = step;
    let stale = false;
    const timer = setTimeout(async () => {
      try {
        const contents = await Promise.all([getEvent(id), resultId ? getEvent(resultId) : undefined]);
        if (stale) return;
        [request, result] = contents;
        failed = whole = false;
      } catch {
        if (!stale) failed = true;
      }
    }, WAIT_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  });

  const text = (value: unknown) =>
    value === undefined || value === null ? '' : typeof value === 'string' ? value : JSON.stringify(value, null, 2);

  const isTool = $derived(step.type.startsWith('tool_'));
  const input = $derived((request?.payload.tool_input ?? {}) as Record<string, unknown>);
  const edits = $derived(
    Array.isArray(input.edits) ? (input.edits as Record<string, unknown>[]) : 'old_string' in input ? [input] : [],
  );
  const said = $derived(
    text(request?.payload.prompt ?? request?.payload.text ?? request?.payload.last_assistant_message ?? request?.payload.message),
  );
  /** Ce qui n'a pas déjà un affichage dédié. */
  const others = $derived(
    Object.entries(input).filter(([key]) => !['command', 'file_path', 'old_string', 'new_string', 'edits', 'content'].includes(key)),
  );
  const output = $derived.by(() => {
    const payload = (step.resultId ? result : request)?.payload;
    const value = (payload?.tool_response ?? payload?.error) as unknown;
    if (value && typeof value === 'object' && 'stdout' in value) {
      const { stdout, stderr } = value as { stdout?: string; stderr?: string };
      return [stdout, stderr].filter(Boolean).join('\n');
    }
    // Le détail d'une modification est déjà affiché au-dessus.
    if (value && typeof value === 'object' && edits.length) return '';
    return text(value);
  });
  const ruleTitle = (id: string) => store.policies.find((p) => p.id === id)?.title ?? id;
</script>

{#snippet block(content: string)}
  <pre>{whole ? content : content.slice(0, MAX_CHARS)}</pre>
  {#if content.length > MAX_CHARS && !whole}
    <button class="button" onclick={() => (whole = true)}>Afficher la suite</button>
  {/if}
{/snippet}

<section aria-label="Détail de l’étape">
  <h2>{step.label}</h2>
  <p class="meta">
    Étape {number}, {time(step.at)}{step.durationMs === null ? '' : `, ${duration(step.durationMs)}`}
    {#if step.state === 'error'}<b class="high">Échec</b>{/if}
    {#if step.state === 'denied'}<b class="medium">Refusé</b>{/if}
  </p>

  {#each findings as { finding, indexes } (finding.id)}
    <div class={['finding', finding.severity]}>
      <h3>{finding.title}</h3>
      <p>{finding.detail}</p>
      {#if indexes.length > 1}
        <p class="proofs">
          Preuves :
          {#each indexes.slice(0, 8) as index (index)}
            <button onclick={() => onselect(index)} disabled={index === number - 1}>étape {index + 1}</button>
          {/each}
        </p>
      {/if}
    </div>
  {/each}

  {#if step.risks.length}
    <p class="risks">Action sensible : {step.risks.map(ruleTitle).join(', ').toLowerCase()}.</p>
  {/if}
  {#if step.decision}<p class="risks">{step.decision}</p>{/if}

  {#if failed}
    <p class="high">Contenu impossible à charger.</p>
  {:else if request}
    {#if isTool}
      {#if input.file_path}<p class="path">{input.file_path}</p>{/if}
      {#if input.command}{@render block(text(input.command))}{/if}
      {#each edits as edit, i (i)}
        <pre class="diff">{#each diff(text(edit.old_string), text(edit.new_string)) as line, j (j)}<span class={{ add: line.kind === '+', del: line.kind === '-' }}>{line.kind} {line.text}{'\n'}</span>{/each}</pre>
      {/each}
      {#if input.content}{@render block(text(input.content))}{/if}
      {#if others.length}
        <dl>{#each others as [key, value] (key)}<dt>{key}</dt><dd>{text(value)}</dd>{/each}</dl>
      {/if}
      {#if output}
        <h3>{step.state === 'error' ? 'Erreur' : 'Résultat'}</h3>
        {@render block(output)}
      {/if}
    {:else if said}
      {#each rich(said) as block, i (i)}
        {#if block.kind === 'code'}
          <pre>{block.text}</pre>
        {:else}
          <p class="said">{#each block.parts as part, j (j)}{#if part.kind === 'bold'}<strong>{part.text}</strong>{:else if part.kind === 'code'}<code>{part.text}</code>{:else}{part.text}{/if}{/each}</p>
        {/if}
      {/each}
    {:else}
      {@render block(text(request.payload))}
    {/if}
    <p class="hash" title="Empreinte SHA-256, qui couvre aussi celle de l’événement précédent">Empreinte {request.hash.slice(0, 16)}</p>
  {/if}
</section>

<style>
  section { min-height: 0; overflow-y: auto; padding: 14px 16px 24px; background: var(--panel); border-left: 1px solid var(--line); }
  h2 { font-size: 16px; }
  h3 { margin: 16px 0 6px; font-size: 13px; }
  .meta { margin-bottom: 14px; font-size: 13px; color: var(--muted); }
  .meta b { margin-left: 8px; }
  .finding { margin-bottom: 14px; padding: 10px 12px; background: var(--raised); border: 1px solid currentColor; border-radius: 4px; }
  .finding h3 { margin: 0 0 4px; font-size: 14px; }
  .finding p { color: var(--text); }
  .proofs { margin-top: 6px; font-size: 13px; }
  .proofs button { padding: 0 2px; border: 0; background: none; color: var(--action); text-decoration: underline; }
  .risks { margin-bottom: 10px; color: var(--caution); }
  .path { margin-bottom: 8px; font: 12.5px/1.5 var(--mono); overflow-wrap: anywhere; }
  pre { margin: 0 0 10px; padding: 10px 12px; background: var(--raised); border: 1px solid var(--line); border-radius: 4px; font: 12.5px/1.55 var(--mono); white-space: pre-wrap; overflow-wrap: anywhere; }
  .diff span { display: block; margin: 0 -12px; padding: 0 12px; }
  .diff .add { background: color-mix(in srgb, var(--normal) 16%, transparent); }
  .diff .del { background: color-mix(in srgb, var(--alert) 14%, transparent); }
  dl { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 4px 14px; margin: 0 0 10px; }
  dt { color: var(--muted); }
  dd { margin: 0; font: 12.5px/1.6 var(--mono); white-space: pre-wrap; overflow-wrap: anywhere; }
  .said code { padding: 1px 4px; background: var(--raised); border-radius: 3px; font: 0.9em var(--mono); }
  .said { max-width: 68ch; margin-bottom: 10px; white-space: pre-wrap; overflow-wrap: anywhere; }
  .hash { margin-top: 16px; font: 11.5px/1.5 var(--mono); color: var(--muted); }
  @media (max-width: 899px) { section { border-left: 0; border-top: 1px solid var(--line); } }
</style>
