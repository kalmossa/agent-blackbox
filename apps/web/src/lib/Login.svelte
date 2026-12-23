<script lang="ts">
  import { ApiError, login } from './api';
  import { store } from './state.svelte';

  let name = $state('');
  let password = $state('');
  let code = $state('');
  let needsCode = $state(false);
  let sending = $state(false);
  let error = $state('');

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    sending = true;
    error = '';
    try {
      store.user = await login(name, password, needsCode ? code : undefined);
    } catch (cause) {
      const { status, step } = cause instanceof ApiError ? cause : { status: 0, step: undefined };
      if (step === 'totp') {
        if (needsCode) error = 'Code incorrect ou déjà utilisé. Attends le suivant.';
        needsCode = true;
        code = '';
        return;
      }
      error =
        status === 401 ? 'Nom ou mot de passe incorrect.'
        : status === 429 ? 'Trop d’essais. Réessaie dans 5 minutes.'
        : 'L’API ne répond pas. Vérifie qu’elle tourne.';
      if (status === 401) password = '';
    } finally {
      sending = false;
    }
  }
</script>

<main>
  <form onsubmit={submit}>
    <h1>Boîte noire</h1>
    <p>Connecte-toi pour lire les sessions et répondre aux agents.</p>
    {#if needsCode}
      <label>
        Code de ton application, ou code de secours
        <!-- svelte-ignore a11y_autofocus -->
        <input name="code" autocomplete="one-time-code" autofocus required bind:value={code} />
      </label>
    {:else}
    <label>Nom <input name="username" autocomplete="username" autocapitalize="none" required bind:value={name} /></label>
    <label>
      Mot de passe
      <input name="password" type="password" autocomplete="current-password" required bind:value={password} />
    </label>
    {/if}
    {#if error}<p class="high" role="alert">{error}</p>{/if}
    <button class="button primary" disabled={sending}>{sending ? 'Vérification…' : 'Se connecter'}</button>
    {#if !needsCode}<p class="help">Pas de compte ? Il se crée sur la machine qui héberge l’outil : <code>npm run user -- add ton-nom</code></p>{/if}
  </form>
</main>

<style>
  main { flex: 1; display: grid; place-items: center; padding: 16px; }
  form { width: 100%; max-width: 340px; display: grid; gap: 14px; }
  h1 { font-size: 22px; }
  p { color: var(--muted); }
  label { display: grid; gap: 4px; font-size: 13px; }
  input { width: 100%; padding: 9px 11px; background: var(--raised); border: 1px solid var(--line); border-radius: 4px; font-size: 16px; }
  .button { min-height: 40px; }
  .high { color: var(--alert); }
  .help { font-size: 12.5px; }
  code { font-family: var(--mono); overflow-wrap: anywhere; }
</style>
