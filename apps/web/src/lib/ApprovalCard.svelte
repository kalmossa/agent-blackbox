<script lang="ts">
  import { answerApproval, type Approval } from './api';
  import { place } from './format';
  import { store } from './state.svelte';

  let { approval }: { approval: Approval } = $props();
  let sending = $state(false);
  let failed = $state(false);

  const mission = $derived(store.missions.find((m) => m.id === approval.sessionId));
  const session = $derived(store.sessions.find((s) => s.id === approval.sessionId));
  const seconds = $derived(Math.max(0, Math.ceil((Date.parse(approval.expiresAt) - store.now) / 1000)));
  const left = $derived(seconds > 90 ? `${Math.round(seconds / 60)} min` : `${seconds} s`);
  const total = $derived(Date.parse(approval.expiresAt) - Date.parse(approval.createdAt));
  const rules = $derived(approval.rules.map((id) => store.policies.find((p) => p.id === id)?.title ?? id));
  const content = $derived(String(approval.payload.command ?? approval.payload.file_path ?? approval.summary));

  async function answer(allow: boolean) {
    sending = true;
    failed = false;
    try {
      await answerApproval(approval.id, allow);
    } catch {
      failed = true;
      await store.refresh(); // peut-être déjà tranchée ailleurs
    } finally {
      sending = false;
    }
  }
</script>

<section aria-label="Validation demandée">
  <div class="time" style:width={`${Math.min(100, (seconds * 100_000) / total)}%`}></div>
  <div class="what">
    <h2>{rules.join(', ')}</h2>
    <p>
      {#if mission}
        {store.agentName(mission.agent)} attend ta réponse, dans sa copie de {mission.project}. Sans réponse dans {left}, ce sera non.
      {:else}
        L’agent attend dans {place(session)}. Sans réponse dans {left}, la question sera posée dans son terminal.
      {/if}
    </p>
    <pre>{approval.tool} · {content}</pre>
    {#if failed}<p class="high" role="alert">La réponse n’est pas passée : la demande a pu expirer.</p>{/if}
  </div>
  {#if store.user?.role === 'OPERATOR'}
  <div class="answers">
    <button class="button" disabled={sending} onclick={() => answer(false)}>Refuser</button>
    <button class="button primary" disabled={sending} onclick={() => answer(true)}>Autoriser</button>
  </div>
  {/if}
</section>

<style>
  section { position: relative; overflow: hidden; display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 16px; align-items: center; padding: 14px 16px; background: var(--raised); border: 1px solid var(--caution); border-radius: 4px; }
  .time { position: absolute; top: 0; left: 0; height: 3px; background: var(--caution); transition: width 1s linear; }
  h2 { font-size: 15px; color: var(--caution); }
  .what p { font-size: 13px; color: var(--muted); }
  .what .high { color: var(--alert); }
  pre { margin: 8px 0 0; max-height: 140px; overflow: auto; font: 12.5px/1.5 var(--mono); white-space: pre-wrap; overflow-wrap: anywhere; }
  .answers { display: flex; gap: 8px; }
  @media (max-width: 599px) {
    section { grid-template-columns: minmax(0, 1fr); }
    .answers .button { flex: 1; min-height: 42px; }
  }
  @media (prefers-reduced-motion: reduce) { .time { transition: none; } }
</style>
