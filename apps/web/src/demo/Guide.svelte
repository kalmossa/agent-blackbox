<script lang="ts">
  import { playLive } from './api';

  const REPO = 'https://github.com/kalmossa/agent-blackbox';
  let starting = $state(false);

  async function live() {
    starting = true;
    const id = await playLive();
    location.hash = `#/s/${id}`;
    starting = false;
  }
</script>

<section aria-label="Visite guidée">
  <p>
    <b>Démo.</b> La boîte noire enregistre ce que font les agents IA, vérifie ce qu’ils racontent et les arrête avant une
    action dangereuse. Données fictives, rien n’est envoyé.
  </p>
  <div class="paths">
    <a class="button" href="#/s/agent-boutique">Voir un vrai agent se tromper</a>
    <button class="button primary" onclick={live} disabled={starting}>Arrêter un agent en direct</button>
    <a class="button" href="#/s/test-affaibli">Démasquer une triche</a>
    <a class="code" href={REPO} target="_blank" rel="noreferrer">Code sur GitHub</a>
  </div>
</section>

<style>
  section { flex: none; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 24px; padding: 10px 16px; background: var(--raised); border-bottom: 1px solid var(--line); }
  p { max-width: 74ch; font-size: 13px; }
  .paths { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  a.button { display: inline-flex; align-items: center; color: inherit; text-decoration: none; }
  .code { color: var(--action); padding: 0 6px; }
  @media (max-width: 899px) {
    .paths { width: 100%; }
    .paths .button { flex: 1 1 100%; justify-content: center; min-height: 40px; }
  }
</style>
