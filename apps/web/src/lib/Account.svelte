<script lang="ts">
  import { renderSVG } from 'uqr';
  import { ApiError, confirmTotp, logout, startTotp } from './api';
  import { store } from './state.svelte';

  let password = $state('');
  let code = $state('');
  let setup = $state.raw<{ secret: string; uri: string } | null>(null);
  let recovery = $state.raw<string[] | null>(null);
  let error = $state('');
  let sending = $state(false);

  async function send(event: SubmitEvent, action: () => Promise<void>, wrong: string) {
    event.preventDefault();
    sending = true;
    error = '';
    try {
      await action();
    } catch (cause) {
      const status = cause instanceof ApiError ? cause.status : 0;
      error = status === 400 ? wrong : status === 429 ? 'Trop d’essais. Réessaie dans 5 minutes.' : 'L’API ne répond pas.';
    } finally {
      sending = false;
    }
  }

  const start = async () => {
    setup = await startTotp(password);
    password = '';
  };
  const confirm = async () => {
    recovery = (await confirmTotp(code)).recoveryCodes;
    setup = null;
    await store.resume();
  };

  async function leave() {
    try {
      await logout();
    } finally {
      location.reload(); // repart d'une page vide : rien ne reste en mémoire
    }
  }
</script>

<main>
  <h1>Compte</h1>
  <p class="muted">
    {store.user?.name}, {store.user?.role === 'OPERATOR' ? 'opérateur : lit, répond aux agents, change les règles' : 'lecture seule'}.
  </p>
  <button class="button" onclick={leave}>Se déconnecter</button>

  <h2>Double authentification</h2>
  {#if recovery}
    <p class="ok">Activée. Garde ces codes de secours hors de cet ordinateur : ils ne seront plus affichés.</p>
    <p class="muted">Chacun remplace une fois ton téléphone, si tu le perds.</p>
    <pre>{recovery.join('\n')}</pre>
  {:else if store.user?.totp}
    <p class="ok">Activée. Un code de ton téléphone est demandé à chaque connexion.</p>
  {:else if setup}
    <p>Scanne ce code avec Google Authenticator, Aegis ou une application du même type.</p>
    <!-- SVG fabriqué ici par uqr à partir d'une adresse encodée : aucun contenu d'agent. -->
    <div class="qr" role="img" aria-label="Code QR à scanner">{@html renderSVG(setup.uri)}</div>
    <p class="muted">Impossible de scanner ? Saisis cette clé : <code>{setup.secret.match(/.{4}/g)?.join(' ')}</code></p>
    <form onsubmit={(e) => send(e, confirm, 'Code incorrect. Vérifie l’heure de ton téléphone.')}>
      <label>
        Code à 6 chiffres
        <input name="code" inputmode="numeric" autocomplete="one-time-code" required bind:value={code} />
      </label>
      <button class="button primary" disabled={sending}>Activer</button>
    </form>
  {:else}
    {#if store.user?.totpMissing}
      <p class="caution">Obligatoire ici : sans elle, tu peux lire mais pas répondre aux agents.</p>
    {/if}
    <p>Avec elle, ton mot de passe volé ne suffit plus : il faut aussi ton téléphone.</p>
    <form onsubmit={(e) => send(e, start, 'Mot de passe incorrect.')}>
      <label>
        Ton mot de passe
        <input name="password" type="password" autocomplete="current-password" required bind:value={password} />
      </label>
      <button class="button primary" disabled={sending}>Commencer</button>
    </form>
  {/if}
  {#if error}<p class="alert" role="alert">{error}</p>{/if}
</main>

<style>
  main { flex: 1; overflow-y: auto; width: 100%; max-width: 620px; margin: 0 auto; padding: 24px 16px; display: grid; gap: 12px; align-content: start; justify-items: start; }
  h1 { font-size: 20px; }
  h2 { font-size: 16px; margin-top: 20px; }
  .muted { color: var(--muted); }
  .ok { color: var(--normal); }
  .caution { color: var(--caution); }
  .alert { color: var(--alert); }
  form { display: grid; gap: 12px; width: 100%; max-width: 320px; }
  label { display: grid; gap: 4px; font-size: 13px; }
  input { width: 100%; padding: 9px 11px; background: var(--raised); border: 1px solid var(--line); border-radius: 4px; font-size: 16px; }
  /* Toujours noir sur blanc : beaucoup d'applications ne lisent pas un code inversé. */
  .qr { width: 200px; height: 200px; padding: 8px; background: #fff; border-radius: 4px; }
  .qr :global(svg) { display: block; width: 100%; height: 100%; }
  code, pre { font-family: var(--mono); overflow-wrap: anywhere; }
  pre { margin: 0; padding: 12px 16px; background: var(--raised); border: 1px solid var(--line); border-radius: 4px; columns: 2; column-gap: 28px; }
  @media (max-width: 479px) { pre { columns: 1; } }
</style>
