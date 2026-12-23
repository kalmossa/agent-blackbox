import {
  type AgentEvent, ApiError, type Approval, type Finding, type Investigation, listApprovals, listPolicies, listSessions, me, type Policy,
  type Session, subscribe, type User,
} from './api';

const FLUSH_MS = 150;
const RETRY_MS = 2_000;

/** État partagé de l'application, tenu à jour par le direct. */
class Store {
  /** `undefined` : pas encore vérifié. `null` : personne n'est connecté. */
  user = $state.raw<User | null | undefined>(undefined);
  sessions = $state.raw<Session[]>([]);
  approvals = $state.raw<Approval[]>([]);
  policies = $state.raw<Policy[]>([]);
  /** Enquêtes suivies en direct depuis l'ouverture de la page. */
  investigations = $state.raw<Investigation[]>([]);
  connected = $state(false);
  loaded = $state(false);
  error = $state('');
  now = $state(Date.now());

  readonly pending = $derived(
    this.approvals.filter((a) => a.status === 'PENDING' && Date.parse(a.expiresAt) > this.now),
  );

  /** Abonnés au contenu d'une session : la vue ouverte. */
  private readonly viewers = new Set<(events: AgentEvent[], findings: Finding[]) => void>();
  private events: AgentEvent[] = [];
  private findings: Finding[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private retry: ReturnType<typeof setTimeout> | undefined;

  /** Reprend la connexion du navigateur, si elle est encore valable. */
  async resume(): Promise<void> {
    try {
      this.user = await me();
      this.error = '';
    } catch (cause) {
      if (this.signedOut(cause)) return;
      this.error = 'L’API ne répond pas. Vérifie que Docker et l’API tournent.';
      setTimeout(() => void this.resume(), RETRY_MS);
    }
  }

  private signedOut(cause: unknown): boolean {
    if (!(cause instanceof ApiError) || cause.status !== 401) return false;
    // Rien de la session précédente ne doit rester à l'écran.
    [this.sessions, this.approvals, this.policies, this.investigations] = [[], [], [], []];
    this.loaded = false;
    this.error = '';
    this.user = null;
    return true;
  }

  start(): () => void {
    void this.refresh();
    const clock = setInterval(() => (this.now = Date.now()), 1000);
    const close = subscribe({
      event: (event) => this.queue(() => this.events.push(event)),
      finding: (finding) => this.queue(() => this.findings.push(finding)),
      approval: (approval) => {
        this.approvals = [approval, ...this.approvals.filter((a) => a.id !== approval.id)];
      },
      investigation: (investigation) => {
        this.investigations = [investigation, ...this.investigations.filter((i) => i.id !== investigation.id)];
      },
      open: () => {
        this.connected = true;
        void this.refresh();
      },
      down: () => (this.connected = false),
    });
    return () => {
      clearInterval(clock);
      clearTimeout(this.timer);
      clearTimeout(this.retry);
      close();
    };
  }

  watch(viewer: (events: AgentEvent[], findings: Finding[]) => void): () => void {
    this.viewers.add(viewer);
    return () => this.viewers.delete(viewer);
  }

  async refresh() {
    clearTimeout(this.retry);
    try {
      [this.sessions, this.approvals, this.policies] = await Promise.all([
        listSessions(), listApprovals(), listPolicies(),
      ]);
      this.loaded = true;
      this.error = '';
    } catch (cause) {
      if (this.signedOut(cause)) return;
      this.error = 'L’API ne répond pas. Vérifie que Docker et l’API tournent.';
      this.retry = setTimeout(() => void this.refresh(), RETRY_MS);
    }
  }

  /** Un import envoie des milliers de messages : on les traite par paquets. */
  private queue(add: () => void) {
    add();
    this.timer ??= setTimeout(() => {
      this.timer = undefined;
      const [events, findings] = [this.events, this.findings];
      [this.events, this.findings] = [[], []];
      for (const viewer of this.viewers) viewer(events, findings);
      listSessions().then((sessions) => (this.sessions = sessions), () => {});
    }, FLUSH_MS);
  }
}

export const store = new Store();
