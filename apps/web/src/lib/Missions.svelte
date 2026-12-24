<script lang="ts">
  import MissionForm from './MissionForm.svelte';
  import MissionList from './MissionList.svelte';
  import MissionView from './MissionView.svelte';
  import { store } from './state.svelte';

  let { id }: { id: string | null } = $props();
  const mission = $derived(store.missions.find((m) => m.id === id));
</script>

<div class={['missions', { opened: id !== null }]}>
  <MissionList selected={id} />
  <main>
    {#if mission}
      {#key mission.id}<MissionView {mission} />{/key}
    {:else if id === null}
      <MissionForm />
    {:else if store.loaded}
      <section><h1>Cette mission n’existe pas</h1><a href="#/missions">Voir les missions</a></section>
    {/if}
  </main>
</div>

<style>
  .missions { flex: 1; min-height: 0; display: grid; grid-template-columns: 288px minmax(0, 1fr); }
  main { min-width: 0; min-height: 0; }
  section { max-width: 56ch; margin: 12vh auto 0; padding: 0 16px; display: grid; gap: 10px; }
  h1 { font-size: 20px; }
  a { color: var(--action); }
  @media (max-width: 899px) {
    /* Sur téléphone : le formulaire et la liste l'un sous l'autre, puis la mission seule. */
    .missions { display: block; overflow-y: auto; }
    .missions.opened > :global(aside) { display: none; }
    .missions:not(.opened) { display: flex; flex-direction: column-reverse; justify-content: flex-end; }
    .missions:not(.opened) > :global(aside) { border: 0; border-top: 1px solid var(--line); }
    .missions:not(.opened) :global(aside .tools) { display: none; }
    .missions :global(.page), .missions :global(article) { height: auto; overflow: visible; }
    main { min-height: auto; }
  }
</style>
