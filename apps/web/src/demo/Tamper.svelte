<script lang="ts">
  import { onDestroy } from 'svelte';
  import { type AgentEvent, restore, tamper } from './api';

  type Props = { sessionId: string; possible: boolean; onchange: (event: AgentEvent | null) => void };
  let { sessionId, possible, onchange }: Props = $props();
  let forged = $state.raw<AgentEvent | null>(null);

  function toggle() {
    if (forged) {
      restore(sessionId);
      forged = null;
    } else forged = tamper(sessionId);
    onchange(forged);
  }
  onDestroy(() => restore(sessionId));
</script>

{#if possible}
  <button onclick={toggle}>{forged ? 'Remettre l’original' : 'Essaie de falsifier l’enregistrement'}</button>
{/if}

<style>
  button { padding: 0; border: 0; background: none; color: var(--action); text-decoration: underline; text-underline-offset: 3px; }
</style>
