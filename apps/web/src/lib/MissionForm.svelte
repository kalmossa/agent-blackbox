<script lang="ts">
  import { ApiError, startMission } from './api';
  import { DEMO } from './demo';
  import { store } from './state.svelte';

  const runners = $derived(store.fleet.filter((r) => r.online));
  const projects = $derived(runners.flatMap((r) => r.projects.map((p) => ({ ...p, runner: r }))));
  /** Le nom du poste ne s'affiche que s'il y en a plusieurs. */
  const label = (p: (typeof projects)[number]) => (runners.length > 1 ? `${p.name} (${p.runner.name})` : p.name);

  let instruction = $state(store.draft);
  // La démo ne sait rejouer que les exemples : le premier est déjà choisi.
  $effect(() => {
    if (DEMO && !instruction) instruction = projects[0]?.ideas[0] ?? '';
  });
  let chosenProject = $state('');
  let chosenAgent = $state('');
  let sending = $state(false);
  let error = $state('');

  const project = $derived(projects.find((p) => label(p) === chosenProject) ?? projects[0]);
  const agents = $derived(project?.runner.agents ?? []);
  const agent = $derived(agents.find((a) => a.id === chosenAgent && a.ready) ?? agents.find((a) => a.ready));
  const allowed = $derived(store.user?.role === 'OPERATOR' && !store.user.totpMissing);

  async function send(event: SubmitEvent) {
    event.preventDefault();
    if (!project || !agent) return;
    sending = true;
    error = '';
    try {
      const mission = await startMission({ runner: project.runner.name, project: project.name, agent: agent.id, instruction: instruction.trim() });
      store.addMission(mission);
      store.draft = '';
      location.hash = `#/missions/${mission.id}`;
    } catch (cause) {
      const status = cause instanceof ApiError ? cause.status : 0;
      error = status === 400 ? 'Écris au moins quelques mots.'
        : status === 409 ? 'Cet agent ou ce projet n’est plus disponible. Attends quelques secondes et réessaie.'
        : 'La mission n’est pas partie. Réessaie.';
    } finally {
      sending = false;
    }
  }
</script>

<div class="page">
  <h1>Confier une mission</h1>
  <p class="intro">
    L’agent travaille sur une copie du projet, et chaque action passe par tes règles. À la fin, tu gardes son travail, tu le
    jettes ou tu le fais corriger.
  </p>

  {#if !allowed}
    <p class="intro">Ton compte est en lecture seule : tu peux suivre les missions, pas en confier.</p>
  {:else if store.loaded && !projects.length}
    <div class="off">
      <h2>{runners.length ? 'Aucun projet déclaré' : 'L’exécuteur est éteint'}</h2>
      <p>{runners.length ? 'Déclare un projet Git sur ton PC :' : 'C’est lui qui lance les agents sur ton PC. Il démarre avec :'}</p>
      <code>{runners.length ? 'npm run project -- add C:\\chemin\\du\\projet' : 'npm start'}</code>
    </div>
  {:else if project}
    <form onsubmit={send}>
      <label class="block">
        <span>Projet</span>
        <select class="field" bind:value={() => label(project), (value) => (chosenProject = value)}>
          {#each projects as p (label(p))}<option value={label(p)}>{label(p)}</option>{/each}
        </select>
      </label>
      <label class="block">
        <span>Que doit-il faire ?</span>
        <textarea class="field" rows="5" maxlength="4000" required bind:value={instruction} readonly={DEMO}
          placeholder="Dis ce que tu veux obtenir, comme à un collègue."></textarea>
      </label>
      {#if project.ideas.length}
        <div class="ideas" role="group" aria-label="Exemples">
          {#each project.ideas as idea (idea)}
            <button type="button" aria-pressed={instruction === idea} onclick={() => (instruction = idea)}>{idea}</button>
          {/each}
        </div>
      {/if}
      <fieldset>
        <legend>Quel agent ?</legend>
        {#each agents as a (a.id)}
          <label class={['agent', { off: !a.ready }]}>
            <input type="radio" name="agent" value={a.id} checked={a === agent} disabled={!a.ready} onchange={() => (chosenAgent = a.id)} />
            <span>
              <b>{a.name}</b>{#if a.model}<small>{a.model}</small>{/if}
              <span class="about">{a.ready ? a.about : a.reason}</span>
            </span>
          </label>
        {/each}
      </fieldset>
      <div class="send">
        <button class="button primary" disabled={sending || !agent || !instruction.trim()}>Confier la mission</button>
        <p>
          {#if DEMO}Ces missions ont été faites par un vrai agent local, puis enregistrées. Elles sont rejouées ici.
          {:else if project.check}Contrôle à la fin : <code>{project.check}</code>
          {:else}Ce projet n’a pas de commande de contrôle.{/if}
        </p>
      </div>
      {#if error}<p class="high" role="alert">{error}</p>{/if}
    </form>
  {/if}
</div>

<style>
  .page { height: 100%; overflow-y: auto; padding: 28px clamp(16px, 5vw, 56px) 40px; }
  .page > * { max-width: 700px; }
  h1 { font-size: 22px; }
  h2 { font-size: 15px; }
  .intro { margin-top: 6px; color: var(--muted); }
  form { display: grid; gap: 18px; margin-top: 24px; }
  .block { display: grid; gap: 6px; }
  .block > span, legend { font-weight: 700; padding: 0; }
  textarea { padding: 9px 10px; line-height: 1.5; resize: vertical; font: inherit; color: inherit; }
  .ideas { display: grid; justify-items: start; gap: 6px; margin-top: -8px; }
  .ideas button { padding: 4px 10px; border: 1px solid var(--line); border-radius: 4px; background: none; color: var(--action); font-size: 13px; text-align: left; }
  .ideas button:hover, .ideas button[aria-pressed='true'] { border-color: var(--action); background: var(--panel); }
  fieldset { display: grid; gap: 8px; margin: 0; padding: 0; border: 0; }
  legend { margin-bottom: 6px; }
  .agent { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 12px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 4px; background: var(--panel); cursor: pointer; }
  .agent:has(:checked) { border-color: var(--action); background: var(--raised); }
  .agent.off { cursor: default; color: var(--muted); }
  .agent input { margin-top: 3px; accent-color: var(--action); }
  .agent small { margin-left: 8px; color: var(--muted); }
  .about { display: block; font-size: 13px; color: var(--muted); }
  .send { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; }
  .send .button { min-height: 40px; }
  .send p { font-size: 13px; color: var(--muted); }
  code { font-family: var(--mono); font-size: 12.5px; }
  .off { display: grid; gap: 8px; margin-top: 24px; }
  .off code { padding: 8px 12px; background: var(--panel); border: 1px solid var(--line); border-radius: 4px; overflow-x: auto; }
  .agent.off { display: grid; margin: 0; }
</style>
