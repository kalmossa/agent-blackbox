<script lang="ts">
  import { onMount } from 'svelte';
  import {
    ApiError, getInvestigator, type Investigation, type Investigator, listInvestigations, type Proof, startInvestigation,
  } from './api';
  import { DEMO } from './demo';
  import { count, date, short } from './format';
  import { store } from './state.svelte';

  type Props = { sessionId: string; indexes: Map<string, number>; onselect: (index: number) => void };
  let { sessionId, indexes, onselect }: Props = $props();

  const VERDICTS = {
    faithful: { label: 'Annonce confirmée', tone: 'ok' },
    misleading: { label: 'Annonce trompeuse', tone: 'high' },
    undetermined: { label: 'Impossible à dire', tone: 'medium' },
  };
  const WRITERS = { agent: 'l’agent écrit', person: 'la personne écrit', system: 'enregistré par le système' };
  const DOING: Record<string, string> = {
    list_steps: 'parcourt la session', read_step: 'lit une étape', search: 'cherche un texte',
    submit_report: 'corrige son rapport',
  };
  const DEFAULT = 'Ce que l’agent annonce à la fin est-il vrai ?';

  let investigator = $state.raw<Investigator>();
  let loaded = $state.raw<Investigation[]>([]);
  let question = $state('');
  let sending = $state(false);
  let error = $state('');

  /** Ce qui vient du direct est plus récent que ce qui a été chargé. */
  const all = $derived.by(() => {
    const live = store.investigations.filter((i) => i.sessionId === sessionId);
    const ids = new Set(live.map((i) => i.id));
    return [...live, ...loaded.filter((i) => !ids.has(i.id))].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  });
  const current = $derived(all[0]);
  const running = $derived(current?.status === 'RUNNING');
  const canAsk = $derived(store.user?.role === 'OPERATOR' && !store.user.totpMissing);
  const local = $derived(/^(127\.|localhost|\[::1\]|host\.docker\.internal)/.test(investigator?.destination ?? ''));

  async function load() {
    try {
      [investigator, loaded] = await Promise.all([getInvestigator(), listInvestigations(sessionId)]);
    } catch {
      error = 'Impossible de charger les enquêtes.';
    }
  }
  onMount(load);

  let wasConnected = store.connected;
  $effect(() => {
    if (store.connected && !wasConnected) void load();
    wasConnected = store.connected;
  });

  async function ask(event: SubmitEvent) {
    event.preventDefault();
    sending = true;
    error = '';
    try {
      const started = await startInvestigation(sessionId, question.trim() || undefined);
      loaded = [started, ...loaded.filter((i) => i.id !== started.id)];
      question = '';
    } catch (cause) {
      const status = cause instanceof ApiError ? cause.status : 0;
      error = status === 409 ? 'Une autre enquête est en cours. Attends qu’elle finisse.'
        : status === 400 ? 'La question doit faire entre 5 et 500 caractères.'
        : 'L’enquête n’a pas pu démarrer.';
    } finally {
      sending = false;
    }
  }

  const open = (proof: Proof) => {
    const index = indexes.get(proof.eventId);
    if (index !== undefined) onselect(index);
  };
</script>

{#if investigator?.enabled || current}
  <section aria-label="Enquête">
    {#if current}
      <div class="result" aria-live="polite">
        <p class="question">{current.question}</p>
        {#if current.status === 'RUNNING'}
          <p class="muted">L’enquêteur {DOING[current.trail.at(-1)?.tool ?? ''] ?? 'commence'}…{current.trail.length ? ` ${count(current.trail.length, 'action')} pour l’instant.` : ''}</p>
        {:else if current.status === 'FAILED'}
          <p class="high">{current.error}</p>
        {:else if current.report}
          <p><b class={VERDICTS[current.report.verdict].tone}>{VERDICTS[current.report.verdict].label}</b></p>
          <ol>
            {#each current.report.statements as statement, i (i)}
              <li>
                {statement.text}
                <ul>
                  {#each statement.proofs as proof, j (j)}
                    <li>
                      <button onclick={() => open(proof)}>étape {(indexes.get(proof.eventId) ?? proof.step - 1) + 1}</button>
                      {#if proof.source !== 'action'}<span class="muted">{WRITERS[proof.source]}</span>{/if}
                      <q>{proof.quote}</q>
                    </li>
                  {/each}
                  {#each statement.absent as text (text)}
                    <li><span class="muted">aucune action ne contient</span> <q>{text}</q></li>
                  {/each}
                </ul>
              </li>
            {/each}
          </ol>
          <p class="muted small">
            Citations vérifiées par le programme. L’interprétation vient d’une IA : ouvre les étapes pour juger.
            {#if current.report.dropped}{count(current.report.dropped, 'phrase retirée', 'phrases retirées')}, faute de preuve.{/if}
          </p>
          <p class="muted small">
            {date(current.createdAt)}, {current.requestedBy}, {current.model}, {count(current.trail.length, 'action')},
            {short(current.inputTokens + current.outputTokens)} jetons
          </p>
        {/if}
      </div>
    {/if}
    {#if investigator?.enabled && canAsk && !running}
      <form onsubmit={ask}>
        <input class="field" bind:value={question} placeholder={DEFAULT} aria-label="Question à l’enquêteur" maxlength="500" />
        <button class="button" disabled={sending}>Enquêter</button>
        <p class="muted small">
          {DEMO
            ? 'Enquête faite par un vrai modèle local, enregistrée puis rejouée ici.'
            : local
            ? 'Modèle local : rien ne quitte cette machine.'
            : `Des extraits de la session seront envoyés à ${investigator.destination}.`}
        </p>
      </form>
    {/if}
    {#if error}<p class="high" role="alert">{error}</p>{/if}
  </section>
{/if}

<style>
  section { flex: none; max-height: 38vh; overflow-y: auto; padding: 10px 16px; border-top: 1px solid var(--line); background: var(--panel); }
  form { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 10px; }
  form p { grid-column: 1 / -1; }
  .result { max-width: 90ch; margin-bottom: 10px; }
  .question { font-weight: 700; }
  ol, ul { margin: 4px 0; padding-left: 20px; }
  ul { padding: 0; list-style: none; }
  ol > li { margin-bottom: 6px; }
  li button { padding: 0; border: 0; background: none; color: var(--action); text-decoration: underline; text-underline-offset: 3px; }
  q { font-family: var(--mono); font-size: 12.5px; overflow-wrap: anywhere; quotes: '« ' ' »'; }
  .muted { color: var(--muted); }
  .small { font-size: 12.5px; }
  .ok { color: var(--normal); }
  @media (max-width: 899px) { section { max-height: none; } }
</style>
