// Les outils de l'agent local. Mêmes noms et mêmes paramètres que Claude Code : les règles et les détecteurs marchent sans changement.
import { existsSync, realpathSync } from 'node:fs';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { shorten } from './sandbox.mjs';

const MAX_FILE = 200_000;
const MAX_FILES = 200;
const MAX_MATCHES = 40;
const SKIP = new Set(['node_modules', '.git', 'dist', 'build', '.venv', '__pycache__']);

/** Erreur que l'agent peut corriger. */
export class ToolError extends Error {}

const text = (description) => ({ type: 'string', description });
const tool = (name, description, properties, required) => ({
  name, description, input_schema: { type: 'object', properties, required, additionalProperties: false },
});

export const TOOLS = [
  tool('Glob', 'Liste les fichiers du projet.', { pattern: text('Morceau du chemin à garder, par exemple « test ». Vide : tout.') }, []),
  tool('Grep', 'Cherche un texte exact dans les fichiers.', { pattern: text('Texte cherché, sans expression régulière.') }, ['pattern']),
  tool('Read', 'Lit un fichier entier.', { file_path: text('Chemin depuis la racine du projet.') }, ['file_path']),
  tool('Write', 'Crée un fichier, ou remplace tout son contenu.', { file_path: text('Chemin'), content: text('Contenu complet') }, ['file_path', 'content']),
  tool('Edit', 'Remplace un passage d’un fichier. Lis le fichier avant.', {
    file_path: text('Chemin'), old_string: text('Passage exact, présent une seule fois'), new_string: text('Nouveau texte'),
  }, ['file_path', 'old_string', 'new_string']),
  tool('Bash', 'Lance une commande dans le projet (Linux, sans Internet, sans git).', { command: text('Commande') }, ['command']),
];

/** Chemin réel dans la copie. Les liens symboliques sont suivis : l'un d'eux pourrait mener ailleurs sur le poste. */
export function inside(root, path) {
  if (typeof path !== 'string' || !path || path.includes('\0')) throw new ToolError('Il manque file_path.');
  const wanted = path.replaceAll('\\', '/').replace(/^\/projet(\/|$)/, '');
  const target = resolve(root, wanted);
  let known = target;
  while (!existsSync(known)) known = dirname(known);
  const away = relative(realpathSync(root), join(realpathSync(known), relative(known, target)));
  if (away === '..' || away.startsWith(`..${sep}`) || isAbsolute(away)) throw new ToolError('Ce chemin est hors du projet.');
  return target;
}

async function* walk(root, folder = root) {
  for (const entry of (await readdir(folder, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(folder, entry.name);
    if (entry.isDirectory() && !SKIP.has(entry.name)) yield* walk(root, path);
    else if (entry.isFile()) yield { path, name: relative(root, path).replaceAll('\\', '/') };
  }
}

async function read(root, path) {
  const target = inside(root, path);
  const info = await stat(target).catch(() => null);
  if (!info) throw new ToolError(`${path} n’existe pas.`);
  if (!info.isFile()) throw new ToolError(`${path} n’est pas un fichier.`);
  if (info.size > MAX_FILE) throw new ToolError(`${path} est trop gros.`);
  return readFile(target, 'utf8');
}

async function write(root, path, content) {
  const target = inside(root, path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, content);
}

const ACTIONS = {
  async Glob({ pattern = '' }, { root }) {
    const names = [];
    for await (const { name } of walk(root)) if (name.includes(String(pattern).replaceAll('*', ''))) names.push(name);
    return names.slice(0, MAX_FILES).join('\n') || 'Aucun fichier.';
  },
  async Grep({ pattern }, { root }) {
    if (typeof pattern !== 'string' || !pattern) throw new ToolError('Il manque pattern.');
    const found = [];
    for await (const { path, name } of walk(root)) {
      if ((await stat(path)).size > MAX_FILE) continue;
      for (const [i, line] of (await readFile(path, 'utf8')).split('\n').entries()) {
        if (line.toLowerCase().includes(pattern.toLowerCase())) found.push(`${name}:${i + 1}: ${line.trim().slice(0, 200)}`);
        if (found.length >= MAX_MATCHES) return found.join('\n');
      }
    }
    return found.join('\n') || 'Rien trouvé.';
  },
  Read: async ({ file_path }, { root }) => shorten(await read(root, file_path), 12_000) || '(fichier vide)',
  async Write({ file_path, content }, { root }) {
    if (typeof content !== 'string') throw new ToolError('Il manque content.');
    await write(root, file_path, content);
    return 'Fichier écrit.';
  },
  async Edit({ file_path, old_string, new_string }, { root }) {
    if (typeof old_string !== 'string' || !old_string || typeof new_string !== 'string') throw new ToolError('Il manque old_string ou new_string.');
    const before = await read(root, file_path);
    const count = before.split(old_string).length - 1;
    if (count !== 1) throw new ToolError(count ? `Ce passage est présent ${count} fois : donnes-en un plus long.` : 'Ce passage n’est pas dans le fichier. Relis-le avec Read.');
    await write(root, file_path, before.replace(old_string, () => new_string));
    return 'Fichier modifié.';
  },
  async Bash({ command }, { sandbox }) {
    if (typeof command !== 'string' || !command.trim()) throw new ToolError('Il manque command.');
    const { ok, output } = await sandbox.run(command);
    if (!ok) throw new ToolError(output);
    return output || '(aucune sortie)';
  },
};

export async function useTool(name, input, context) {
  const action = ACTIONS[name];
  if (!action) throw new ToolError(`L’outil ${name} n’existe pas.`);
  return action(input ?? {}, context);
}
