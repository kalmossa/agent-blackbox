<script lang="ts">
  import ApprovalCard from './ApprovalCard.svelte';
  import { date } from './format';
  import { store } from './state.svelte';

  const past = $derived(store.approvals.filter((a) => !store.pending.includes(a)));
  const STATUS = { PENDING: 'Sans réponse', ALLOWED: 'Autorisée', DENIED: 'Refusée', EXPIRED: 'Sans réponse' };
</script>

<main>
  <h1>Validations</h1>
  {#each store.pending as approval (approval.id)}
    <ApprovalCard {approval} />
  {:else}
    <p class="calm">Rien n’attend ta réponse. Quand un agent voudra faire une action sensible, il s’arrêtera ici.</p>
  {/each}

  {#if past.length}
    <h2>Déjà traitées</h2>
    <div class="scroll">
      <table>
        <thead><tr><th>Date</th><th>Réponse</th><th>Par</th><th>Outil</th><th>Action demandée</th></tr></thead>
        <tbody>
          {#each past as a (a.id)}
            <tr>
              <td>{date(a.createdAt)}</td>
              <td class={{ high: a.status === 'DENIED', ok: a.status === 'ALLOWED' }}>{STATUS[a.status]}</td>
              <td>{a.decidedBy ?? ''}</td>
              <td>{a.tool}</td>
              <td class="action"><a href={`#/s/${encodeURIComponent(a.sessionId)}`}>{a.summary}</a></td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
</main>

<style>
  main { flex: 1; overflow-y: auto; width: 100%; max-width: 980px; margin: 0 auto; padding: 24px 16px; display: grid; gap: 12px; align-content: start; }
  h1 { font-size: 20px; }
  h2 { font-size: 15px; margin-top: 20px; }
  .calm { max-width: 60ch; color: var(--muted); }
  .scroll { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; }
  th { font-size: 12px; font-weight: 400; color: var(--muted); text-align: left; }
  th, td { padding: 8px 14px 8px 0; border-bottom: 1px solid var(--line); vertical-align: top; white-space: nowrap; }
  .action { width: 100%; white-space: normal; overflow-wrap: anywhere; min-width: 220px; font: 12.5px/1.6 var(--mono); }
  a { color: inherit; text-decoration-color: var(--line); text-underline-offset: 3px; }
  a:hover { text-decoration-color: currentColor; }
  .ok { color: var(--normal); }
</style>
