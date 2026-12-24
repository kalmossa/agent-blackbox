<script lang="ts">
  import { rich } from './rich';

  let { text }: { text: string } = $props();
</script>

{#each rich(text) as block, i (i)}
  {#if block.kind === 'code'}
    <pre>{block.text}</pre>
  {:else}
    <p>{#each block.parts as part, j (j)}{#if part.kind === 'bold'}<strong>{part.text}</strong>{:else if part.kind === 'code'}<code>{part.text}</code>{:else}{part.text}{/if}{/each}</p>
  {/if}
{/each}

<style>
  p { white-space: pre-wrap; overflow-wrap: anywhere; }
  code, pre { font-family: var(--mono); font-size: 12.5px; }
  code { padding: 1px 4px; border-radius: 3px; background: var(--raised); }
  pre { margin: 8px 0; padding: 8px 10px; overflow-x: auto; background: var(--raised); border: 1px solid var(--line); border-radius: 4px; }
</style>
