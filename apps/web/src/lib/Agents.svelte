<script lang="ts">
  import { onMount } from 'svelte';
  import { getInvestigator, type Investigator } from './api';
  import { count, date } from './format';
  import { store } from './state.svelte';

  let investigator = $state.raw<Investigator>();
  onMount(() => void getInvestigator().then((i) => (investigator = i), () => {}));

  /** Agents vus par le capteur, mais que la boîte noire ne lance pas elle-même. */
  const WATCHED: Record<string, { name: string; about: string }> = {
    'claude-code': { name: 'Claude Code dans ton terminal', about: 'Celui que tu lances toi-même. Il envoie chaque action ici, et les règles s’appliquent à lui aussi.' },
    demo: { name: 'Agent de démonstration', about: 'Un agent fictif, joué par « npm run demo » pour découvrir l’outil.' },
    'agent-boutique': { name: 'Service client', about: 'Un agent LangGraph qui répond aux clients d’une boutique fictive, branché par OpenTelemetry.' },
  };

  type Row = {
    id: string; name: string; model: string; about: string; state: string; tone: string;
    missions: number; kept: number; discarded: number; sessions: number; findings: number; last: string | null; doing: string | null;
  };

  const rows = $derived.by((): Row[] => {
    const missionIds = new Set(store.missions.map((m) => m.id));
    const measure = (agent: string, mine: (id: string) => boolean) => {
      const sessions = store.sessions.filter((s) => s.agent === agent && mine(s.id));
      return { sessions: sessions.length, findings: sessions.reduce((sum, s) => sum + s.findingCount, 0), last: sessions[0]?.lastEventAt ?? null };
    };
    const launched = [...new Map(store.fleet.flatMap((r) => r.agents.map((a) => [a.id, { ...a, online: r.online }] as const))).values()].map((a) => {
      const missions = store.missions.filter((m) => m.agent === a.id);
      const now = missions.find((m) => m.status === 'RUNNING');
      return {
        id: a.id, name: a.name, model: a.model, about: a.about,
        state: !a.online ? 'Éteint' : now ? 'Au travail' : a.ready ? 'Prêt' : a.reason,
        tone: now ? 'busy' : a.online && a.ready ? 'ok' : 'wait',
        missions: missions.length, kept: missions.filter((m) => m.status === 'KEPT').length, discarded: missions.filter((m) => m.status === 'DISCARDED').length,
        ...measure(a.id, (id) => missionIds.has(id)), doing: now?.id ?? null,
      };
    });
    const watched = [...new Set(store.sessions.filter((s) => !missionIds.has(s.id)).map((s) => s.agent))].map((agent) => {
      const m = measure(agent, (id) => !missionIds.has(id));
      return {
        id: `vu-${agent}`, name: WATCHED[agent]?.name ?? agent, model: '', about: WATCHED[agent]?.about ?? 'Lancé ailleurs. Il envoie ce qu’il fait à la boîte noire.',
        state: 'Surveillé seulement', tone: 'quiet', missions: 0, kept: 0, discarded: 0, ...m, doing: null,
      };
    });
    return [...launched, ...watched];
  });
  const asking = $derived(store.policies.filter((p) => p.action === 'ask').length);
  const denying = $derived(store.policies.filter((p) => p.action === 'deny').length);
</script>

<main>
  <h1>Agents</h1>
  <p class="intro">Un agent est une IA qui agit seule : elle lit des fichiers, les modifie, lance des commandes. Voici ceux que la boîte noire connaît.</p>

  <h2>Ceux qui travaillent</h2>
  <ul>
    {#each rows as r (r.id)}
      <li>
        <div class="who">
          <h3>{r.name}{#if r.model}<small>{r.model}</small>{/if}</h3>
          <p class={['state', r.tone]}>{#if r.doing}<a href={`#/missions/${r.doing}`}>{r.state}</a>{:else}{r.state}{/if}</p>
        </div>
        <p>{r.about}</p>
        <p class="numbers">
          {#if r.missions}<span>{count(r.missions, 'mission')}, {count(r.kept, 'gardée')}, {count(r.discarded, 'jetée')}</span>{/if}
          <span>{r.sessions ? count(r.sessions, 'session enregistrée', 'sessions enregistrées') : 'Rien d’enregistré pour l’instant'}</span>
          {#if r.findings}<span class="wait">{count(r.findings, 'constat')}</span>{/if}
          {#if r.last}<span>Vu le {date(r.last)}</span>{/if}
        </p>
      </li>
    {:else}
      {#if store.loaded}<li><p>Aucun agent pour l’instant. Lance « npm start » pour allumer ceux de ton PC.</p></li>{/if}
    {/each}
  </ul>

  <h2>Ceux qui les contrôlent</h2>
  <ul>
    <li>
      <div class="who"><h3>Les règles</h3><p class="state">Avant chaque action</p></div>
      <p>Un programme, pas une IA. {count(denying, 'règle bloque', 'règles bloquent')} sans discuter, {count(asking, 'autre demande', 'autres demandent')} ton accord. <a href="#/regles">Les régler</a></p>
    </li>
    <li>
      <div class="who"><h3>Les détecteurs</h3><p class="state">Pendant la session</p></div>
      <p>Sept programmes Python qui cherchent les ennuis connus : test affaibli, refus contourné, échec répété, annonce contredite…</p>
    </li>
    <li>
      <div class="who">
        <h3>L’enquêteur{#if investigator?.model}<small>{investigator.model}</small>{/if}</h3>
        <p class="state">{investigator?.enabled ? 'À la fin de chaque mission' : 'Désactivé'}</p>
      </div>
      <p>Une seconde IA, qui ne peut que lire. Elle compare ce que l’agent annonce à ce qu’il a fait, et doit citer ses preuves.</p>
    </li>
    <li>
      <div class="who"><h3>Toi</h3><p class="state">Dernier mot</p></div>
      <p>Rien n’entre dans ton projet sans que tu cliques sur « Garder ».</p>
    </li>
  </ul>
</main>

<style>
  main { flex: 1; overflow-y: auto; width: 100%; max-width: 860px; margin: 0 auto; padding: 24px 16px 40px; }
  h1 { font-size: 20px; }
  h2 { margin: 28px 0 4px; font-size: 15px; }
  h3 { font-size: 15px; }
  small { margin-left: 8px; font-size: 12.5px; font-weight: 400; color: var(--muted); }
  .intro { max-width: 70ch; margin-top: 6px; color: var(--muted); }
  ul { margin: 0; padding: 0; list-style: none; }
  li { padding: 14px 0; border-bottom: 1px solid var(--line); }
  li > p { max-width: 74ch; }
  .who { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 16px; }
  .state, .numbers { font-size: 13px; color: var(--muted); }
  .numbers { display: flex; flex-wrap: wrap; gap: 2px 18px; margin-top: 4px; }
  .busy { color: var(--action); }
  .ok { color: var(--normal); }
  .wait { color: var(--caution); }
  a { color: var(--action); text-underline-offset: 3px; }
</style>
