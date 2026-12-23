<script lang="ts">
  import { type Action, setPolicy } from './api';
  import { store } from './state.svelte';

  const ACTIONS: [Action, string][] = [['off', 'Ignorer'], ['flag', 'Noter'], ['ask', 'Demander'], ['deny', 'Refuser']];
  let error = $state('');
  const operator = $derived(store.user?.role === 'OPERATOR');

  async function change(id: string, action: Action) {
    const before = store.policies;
    store.policies = before.map((p) => (p.id === id ? { ...p, action } : p));
    error = '';
    try {
      await setPolicy(id, action);
    } catch {
      store.policies = before;
      error = 'La règle n’a pas été enregistrée. Réessaie.';
    }
  }
</script>

<main>
  <h1>Règles</h1>
  <p class="intro">
    Chaque outil passe par ces règles avant d’être exécuté. « Noter » laisse passer et marque l’étape. « Demander » arrête
    l’agent jusqu’à ta réponse. « Refuser » bloque sans demander.
  </p>
  {#if !operator}<p class="intro">Ton compte est en lecture seule : tu ne peux pas les changer.</p>{/if}
  {#if error}<p class="high" role="alert">{error}</p>{/if}
  {#each store.policies as policy (policy.id)}
    <fieldset disabled={!operator}>
      <legend>{policy.title}</legend>
      <p>{policy.description}</p>
      <div class="choices">
        {#each ACTIONS as [action, label] (action)}
          <label class={action}>
            <input type="radio" name={policy.id} checked={policy.action === action} onchange={() => change(policy.id, action)} />
            <span>{label}</span>
          </label>
        {/each}
      </div>
    </fieldset>
  {/each}
</main>

<style>
  main { flex: 1; overflow-y: auto; width: 100%; max-width: 980px; margin: 0 auto; padding: 24px 16px; }
  h1 { font-size: 20px; }
  .intro { max-width: 68ch; margin: 6px 0 16px; color: var(--muted); }
  fieldset { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0 24px; align-items: center; margin: 0; padding: 14px 0; border: 0; border-top: 1px solid var(--line); }
  legend { float: left; grid-column: 1; padding: 0; font-weight: 700; }
  fieldset > p { grid-column: 1; font-size: 13px; color: var(--muted); }
  .choices { grid-column: 2; grid-row: 1 / span 2; display: flex; border: 1px solid var(--line); border-radius: 4px; overflow: hidden; background: var(--raised); }
  .choices label { position: relative; }
  .choices label + label { border-left: 1px solid var(--line); }
  .choices input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
  .choices span { display: block; padding: 6px 12px; }
  .choices input:checked + span { background: var(--action); color: var(--on-action); }
  .deny input:checked + span { background: var(--alert); color: var(--bg); }
  .ask input:checked + span { background: var(--caution); color: var(--bg); }
  fieldset:disabled .choices { opacity: 0.6; }
  fieldset:disabled input { cursor: not-allowed; }
  .choices input:focus-visible + span { outline: 2px solid var(--action); outline-offset: -4px; }
  @media (max-width: 720px) {
    fieldset { grid-template-columns: minmax(0, 1fr); gap: 8px; }
    .choices { grid-column: 1; grid-row: auto; }
    .choices label { flex: 1; text-align: center; }
    .choices span { padding: 10px 4px; }
  }
</style>
