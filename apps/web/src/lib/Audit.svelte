<script lang="ts">
  import { onMount } from 'svelte';
  import { type AuditEntry, listAudit } from './api';
  import { date } from './format';

  let entries = $state.raw<AuditEntry[] | null>(null);
  let failed = $state(false);
  const LABELS: Record<string, string> = {
    login: 'Connexion', login_failed: 'Connexion refusée', logout: 'Déconnexion',
    approval: 'Réponse à un agent', policy: 'Règle changée', account: 'Compte',
    investigation: 'Enquête', mission: 'Mission',
  };

  onMount(async () => {
    try {
      entries = await listAudit();
    } catch {
      failed = true;
    }
  });
</script>

<main>
  <h1>Accès</h1>
  <p class="intro">Qui s’est connecté, qui a répondu à un agent, qui a changé une règle. Les 100 dernières lignes.</p>
  {#if failed}<p class="high" role="alert">Impossible de charger le journal des accès. Recharge la page.</p>{/if}
  {#if entries}
    <div class="scroll">
      <table>
        <thead><tr><th>Date</th><th>Qui</th><th>Quoi</th><th>Détail</th></tr></thead>
        <tbody>
          {#each entries as e (e.id)}
            <tr>
              <td>{date(e.at)}</td>
              <td>{e.actor}</td>
              <td class={{ high: e.action === 'login_failed' }}>{LABELS[e.action] ?? e.action}</td>
              <td class="detail">{e.detail}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
</main>

<style>
  main { flex: 1; overflow-y: auto; width: 100%; max-width: 980px; margin: 0 auto; padding: 24px 16px; }
  h1 { font-size: 20px; }
  .intro { max-width: 68ch; margin: 6px 0 16px; color: var(--muted); }
  .scroll { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; }
  th { font-size: 12px; font-weight: 400; color: var(--muted); text-align: left; }
  th, td { padding: 8px 14px 8px 0; border-bottom: 1px solid var(--line); vertical-align: top; white-space: nowrap; }
  .detail { width: 100%; min-width: 200px; white-space: normal; overflow-wrap: anywhere; color: var(--muted); }
  .high { color: var(--alert); }
</style>
