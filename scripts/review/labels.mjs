// Une étape en clair : « Capture de l'écran » plutôt que « mcp__Claude_Browser__computer ».
const KINDS = {
  Bash: 'Commande', PowerShell: 'Commande', Edit: 'Modifie', MultiEdit: 'Modifie', NotebookEdit: 'Modifie', Write: 'Écrit', Read: 'Lit',
  Grep: 'Cherche', Glob: 'Cherche', WebSearch: 'Web', WebFetch: 'Web', Agent: 'Délègue', AskUserQuestion: 'Demande',
};
const CLICKS = { left_click: 'clic', double_click: 'double clic', right_click: 'clic droit', type: 'saisie', key: 'touche', scroll: 'défilement', screenshot: 'capture de l’écran', zoom: 'capture agrandie', wait: 'attente' };
const VIEWS = { mobile: 'taille téléphone', tablet: 'taille tablette', desktop: 'taille ordinateur' };

const base = (path) => String(path).split(/[\\/]/).at(-1);
const cut = (text, max = 160) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const list = (value) => (Array.isArray(value) ? value : []);

export function kindOf(tool) {
  if (!tool) return 'Dit';
  if (KINDS[tool]) return KINDS[tool];
  if (/browser|chrome|preview/i.test(tool)) return 'Navigateur';
  return /sql/i.test(tool) ? 'Base' : 'Outil';
}

/** Le dossier de départ et les scripts collés dans la commande cachent ce qu'elle fait. */
function command(text) {
  const useful = text.replace(/^\s*(cd|Set-Location)\s+("[^"]*"|'[^']*'|\S+)\s*(&&|;|\n)\s*/, '').trim();
  const [first] = useful.split('\n');
  const written = first.match(/^cat\s+>>?\s*("[^"]+"|'[^']+'|\S+)\s*<</);
  if (written) return `écrit ${base(written[1].replace(/["']/g, ''))}`;
  return first.replace(/\s*<<-?\s*['"]?\w+['"]?.*$/, ' (script)');
}

function browser(name, input) {
  if (name === 'computer') return CLICKS[input.action] ?? String(input.action ?? 'action');
  if (name === 'navigate' || (name === 'preview_start' && input.url)) return `ouvre ${input.url}`;
  if (name === 'preview_start') return `démarre ${input.name ?? 'le serveur'}`;
  if (name === 'preview_stop') return 'arrête le serveur';
  if (name === 'resize_window') return VIEWS[input.preset] ?? `fenêtre de ${input.width} × ${input.height}`;
  if (name === 'javascript_tool' || name === 'preview_eval') return 'script dans la page';
  if (name === 'read_page' || name === 'get_page_text') return 'lecture de la page';
  if (name === 'read_console_messages' || name === 'preview_console_logs') return 'messages de la console';
  if (name === 'form_input') return 'champ rempli';
  return name.replaceAll('_', ' ');
}

function titleOf(tool, input, summary) {
  const name = tool.split('__').at(-1);
  if (typeof input.command === 'string') return input.description ? String(input.description) : command(input.command);
  if (input.file_path) return base(input.file_path);
  if (name === 'browser_batch') {
    const steps = list(input.actions).map((a) => browser(String(a?.name ?? '').split('__').at(-1), a?.input ?? {}));
    return capital([...new Set(steps)].join(', ')) || 'Suite d’actions';
  }
  if (kindOf(tool) === 'Navigateur') return capital(browser(name, input));
  if (tool === 'AskUserQuestion') return list(input.questions).map((q) => q?.question).filter(Boolean).join(' ') || 'Question';
  if (typeof input.pattern === 'string') return input.path ? `${input.pattern} dans ${base(input.path)}` : input.pattern;
  if (typeof input.query === 'string') return input.query.trim().split('\n')[0];
  return summary || name.replaceAll('_', ' ');
}

/** De quoi distinguer cinq modifications du même fichier sans les ouvrir. */
function hintOf(tool, input) {
  if (input.new_string !== undefined) {
    const before = new Set(String(input.old_string).split('\n').map((l) => l.trim()));
    return String(input.new_string).split('\n').map((l) => l.trim()).find((l) => l && !before.has(l)) ?? 'suppression';
  }
  if (tool === 'Read' && input.offset) return `à partir de la ligne ${input.offset}`;
  return input.description && typeof input.command === 'string' ? command(input.command) : '';
}

/** Le bilan des tests s'il y en a un, sinon la dernière ligne : elle dit presque toujours si la commande a marché. */
const TESTS = /\b\d+ (passed|failed|tests? passed|passing|failing)\b|^ℹ (pass|fail) \d/i;
function resultOf(kind, status, output) {
  if (status === 'failed' || kind === 'Commande') {
    const lines = String(output).split('\n').map((l) => l.trim()).filter((l) => l && !/^\[image/i.test(l));
    return lines.findLast((l) => TESTS.test(l)) ?? (status === 'failed' ? lines[0] : lines.at(-1)) ?? '';
  }
  return '';
}

export function describe({ tool, input = {}, summary = '', output = '', status }) {
  const kind = kindOf(tool);
  if (!tool) return { kind, title: cut(output.replace(/[`*]{1,3}/g, ''), 300), hint: '', result: '' };
  return { kind, title: cut(titleOf(tool, input, summary), 220), hint: cut(hintOf(tool, input), 130), result: cut(resultOf(kind, status, output), 130) };
}
