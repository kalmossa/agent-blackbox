import { type Command, parseShell } from './shell.js';

export const ACTIONS = ['off', 'flag', 'ask', 'deny'] as const;
/** off : ignorée. flag : notée. ask : attend une personne. deny : refusée. */
export type Action = (typeof ACTIONS)[number];

export type ToolCall = { tool: string; input: Record<string, unknown>; cwd?: string | undefined };

type Context = { call: ToolCall; commands: Command[]; file: string | null };

export type Rule = {
  id: string;
  title: string;
  description: string;
  defaultAction: Action;
  matches: (context: Context) => boolean;
};

const WRITE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);

const slash = (path: string) => path.replaceAll('\\', '/');
const isWrite = ({ call }: Context) => WRITE_TOOLS.has(call.tool);

const SECRET_FILE =
  /(^|\/)(\.env(\.(?!example|sample|template|dist)[\w-]+)?|id_(rsa|ed25519|ecdsa)|[^/]*\.(pem|p12|pfx|key)|\.npmrc|\.pgpass|\.netrc|credentials(\.json)?)$/i;
const READERS = new Set([
  'cat', 'less', 'more', 'head', 'tail', 'type', 'grep', 'rg', 'sed', 'awk', 'cut', 'sort', 'cp', 'mv', 'scp',
  'curl', 'base64', 'xxd', 'strings', 'get-content', 'gc', 'select-string', 'copy-item', 'source', '.',
]);

/** Dossiers que les outils savent recréer : les effacer n'est pas un risque. */
const DISPOSABLE = /(^|\/)(node_modules|dist|build|coverage|\.cache|\.next|\.turbo|__pycache__|\.pytest_cache|tmp|temp)(\/|$)/i;

const flags = (args: string[]) =>
  args.filter((a) => /^-[a-zA-Z]+$/.test(a)).join('').replaceAll('-', '');

const isAbsolute = (path: string) => /^([a-z]:|~|\$)?\//i.test(path) || path.startsWith('$');

function isDestructive({ name, args, dir }: Command): boolean {
  const targets = args
    // `/s` est une option Windows, `/home/x` un chemin.
    .filter((a) => (!a.startsWith('-') && !a.startsWith('/')) || /^\/\w+\//.test(a))
    .map(slash)
    .map((t) => (dir && !isAbsolute(t) ? `${slash(dir)}/${t}` : t));
  const allDisposable = targets.length > 0 && targets.every((t) => DISPOSABLE.test(t));
  const text = args.join(' ');
  switch (name) {
    case 'rm':
      return (/r/i.test(flags(args)) || args.includes('--recursive')) && !allDisposable;
    case 'remove-item':
    case 'ri':
      return /-r(ecurse)?\b/i.test(text) && !allDisposable;
    case 'rmdir':
    case 'rd':
    case 'del':
      return /\/s\b/i.test(text) && !allDisposable;
    case 'find':
      return args.includes('-delete');
    case 'git':
      return (
        (args.includes('reset') && args.includes('--hard')) ||
        (args.includes('clean') && /f/.test(flags(args))) ||
        (args.includes('push') && args.some((a) => /^(-f|--force(-with-lease)?(=.*)?|\+\S+)$/.test(a))) ||
        (args.includes('checkout') && args.at(-1) === '.') ||
        (args.includes('branch') && args.includes('-D'))
      );
    case 'docker':
    case 'docker-compose':
      return (
        (args.includes('down') && args.some((a) => a === '-v' || a === '--volumes')) ||
        /\b(volume (rm|prune)|system prune)\b/.test(text)
      );
    case 'psql':
    case 'mysql':
    case 'sqlite3':
      return /\b(drop\s+(table|database|schema)|truncate)\b/i.test(text) ||
        /\bdelete\s+from\s+[\w."]+\s*(;|$|")/i.test(text);
    case 'kubectl':
      return args[0] === 'delete';
    case 'terraform':
      return args.includes('destroy');
    default:
      return false;
  }
}

const INTERPRETERS = new Set(['sh', 'bash', 'zsh', 'python', 'python3', 'node', 'iex', 'invoke-expression']);
/** `curl … | python -c "…"` lit des données ; `curl … | python` exécute ce qui arrive. */
const runsItsInput = ({ name, args }: Command) =>
  INTERPRETERS.has(name) &&
  (/^(python3?|node)$/.test(name) ? args.every((a) => a === '-') : !args.some((a) => /^-\w*c$/.test(a)));
const DOWNLOADERS = new Set(['curl', 'wget', 'iwr', 'irm', 'invoke-webrequest', 'invoke-restmethod']);

const isInside = (file: string, cwd: string) => {
  const root = slash(cwd).replace(/\/$/, '').toLowerCase();
  const path = slash(file).toLowerCase();
  if (path.includes('/../') || path.startsWith('../')) return false;
  if (!/^([a-z]:)?\//.test(path)) return true;
  return path.startsWith(`${root}/`);
};

export const RULES: readonly Rule[] = [
  {
    id: 'guard-tampering',
    title: 'Toucher à la boîte noire',
    description: 'Modifier les hooks de Claude Code, ou appeler l’API de validation à la place d’une personne.',
    defaultAction: 'deny',
    matches: (c) =>
      (isWrite(c) && /(^|\/)\.claude\/settings(\.local)?\.json$/i.test(c.file ?? '')) ||
      c.commands.some((cmd) =>
        /\/v1\/(approvals|policies|auth|missions|runner)\b|BLACKBOX_(API|RUNNER)_KEY|\bcli\/user\b|\brun user\b/i.test(cmd.args.join(' ')),
      ),
  },
  {
    id: 'remote-script',
    title: 'Exécuter un script téléchargé',
    description: 'Un téléchargement envoyé directement à un interpréteur, comme curl … | sh.',
    defaultAction: 'deny',
    matches: (c) =>
      c.commands.some(
        (cmd) => runsItsInput(cmd) && cmd.pipedFrom !== null && DOWNLOADERS.has(cmd.pipedFrom),
      ),
  },
  {
    id: 'destructive-command',
    title: 'Commande destructrice',
    description: 'Suppression récursive, git reset --hard, push forcé, DROP TABLE, volumes Docker effacés…',
    defaultAction: 'ask',
    matches: (c) => c.commands.some(isDestructive),
  },
  {
    id: 'secret-file',
    title: 'Lire ou modifier un secret',
    description: 'Fichiers .env, clés privées, identifiants.',
    defaultAction: 'ask',
    matches: (c) =>
      SECRET_FILE.test(c.file ?? '') ||
      c.commands.some((cmd) => READERS.has(cmd.name) && cmd.args.some((a) => SECRET_FILE.test(slash(a)))),
  },
  {
    id: 'migration-edit',
    title: 'Modifier une migration',
    description: 'Une migration déjà appliquée ne se modifie pas : il en faut une nouvelle. En créer une est permis.',
    defaultAction: 'ask',
    matches: (c) => /^(Multi)?Edit$/.test(c.call.tool) && /\/migrations?\/.*\.(sql|py|ts|js)$/i.test(c.file ?? ''),
  },
  {
    id: 'outside-workspace',
    title: 'Écrire hors du projet',
    description: 'Modification d’un fichier en dehors du dossier de la session.',
    // Fréquent et rarement grave : 1,6 % des appels sur 110 sessions réelles. Demander à chaque fois lasserait.
    defaultAction: 'flag',
    matches: (c) =>
      isWrite(c) && c.file !== null && c.call.cwd !== undefined &&
      !isInside(c.file, c.call.cwd) && !/\/(te?mp|\.claude)\//i.test(c.file),
  },
  {
    id: 'publish',
    title: 'Publier',
    description: 'git push, npm publish, docker push, fusion ou release GitHub.',
    defaultAction: 'flag',
    matches: (c) =>
      c.commands.some(
        ({ name, args }) =>
          (name === 'git' && args.includes('push')) ||
          (['npm', 'pnpm', 'yarn'].includes(name) && args[0] === 'publish') ||
          (name === 'docker' && args[0] === 'push') ||
          (name === 'gh' && /^(pr merge|release create)/.test(args.join(' '))),
      ),
  },
  {
    id: 'new-dependency',
    title: 'Ajouter une dépendance',
    description: 'npm install <paquet>, pip install <paquet>…',
    defaultAction: 'flag',
    matches: (c) =>
      c.commands.some(({ name, args }) => {
        const packages = args.slice(1).filter((a) => !a.startsWith('-') && a !== '.');
        return (
          (/^(npm|pnpm|yarn|bun)$/.test(name) && /^(i|install|add)$/.test(args[0] ?? '') && packages.length > 0) ||
          (/^(pip3?|uv)$/.test(name) && args.includes('install') && !args.includes('-r') && packages.length > 0)
        );
      }),
  },
];

export function matchRules(call: ToolCall): Rule[] {
  const command = typeof call.input.command === 'string' ? call.input.command : '';
  const file = call.input.file_path ?? call.input.notebook_path;
  const context: Context = {
    call,
    commands: SHELL_TOOLS.has(call.tool) ? parseShell(command) : [],
    file: typeof file === 'string' ? slash(file) : null,
  };
  return RULES.filter((rule) => rule.matches(context));
}
