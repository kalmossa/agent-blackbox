// La copie de travail d'une mission. L'agent ne touche jamais au vrai dossier : il faut une décision pour y ramener son travail.
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { MISSIONS } from './config.mjs';
import { git } from './git.mjs';

const MAX_DIFF = 200_000;
const AUTHOR = ['-c', 'user.name=Agent (boîte noire)', '-c', 'user.email=agent@boite-noire.invalid', '-c', 'commit.gpgsign=false'];

export class Workspace {
  /** @param {string} folder @param {{ project: string, branch: string, base: string }} info */
  constructor(folder, info) {
    this.folder = folder;
    this.info = info;
    /** Le dossier que voit l'agent. */
    this.root = join(folder, info.project);
    /** Le dépôt est ailleurs : un agent ne peut pas y glisser un réglage que Git exécuterait ensuite sur ce poste. */
    this.repo = join(folder, 'depot.git');
  }

  static folder(id) {
    // L'identifiant vient du serveur : il ne doit pas désigner un autre dossier.
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error('Identifiant de mission invalide.');
    return resolve(MISSIONS, id);
  }

  static async create(id, project) {
    const folder = Workspace.folder(id);
    await mkdir(folder, { recursive: true });
    const base = (await git(['-C', project.path, 'rev-parse', 'HEAD'])).trim();
    const work = new Workspace(folder, { project: basename(project.name), branch: `agent/${id.slice(0, 8)}`, base });
    // Une copie complète, sans lien avec l'original. Les fichiers ignorés par Git, dont .env, n'y sont pas.
    await git(['clone', '--quiet', '--no-hardlinks', '--separate-git-dir', work.repo, project.path, work.root]);
    await rm(join(work.root, '.git'));
    await work.git('remote', 'remove', 'origin');
    await work.git('switch', '--quiet', '--create', work.info.branch);
    await writeFile(join(folder, 'mission.json'), JSON.stringify(work.info));
    return work;
  }

  /** Reprend la copie d'une mission précédente, avec ce qui a déjà été fait. */
  static async takeOver(id, previousId) {
    await rename(Workspace.folder(previousId), Workspace.folder(id));
    return Workspace.open(id);
  }

  static async open(id) {
    const folder = Workspace.folder(id);
    return new Workspace(folder, JSON.parse(await readFile(join(folder, 'mission.json'), 'utf8')));
  }

  static remove(id) {
    return rm(Workspace.folder(id), { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }

  git(...args) {
    return git([`--git-dir=${this.repo}`, `--work-tree=${this.root}`, ...args], { cwd: this.root });
  }

  /** Enregistre ce que l'agent a laissé, puis compare avec le point de départ. */
  async collect(title) {
    await this.git('add', '--all');
    if (await this.git('diff', '--cached', '--name-only')) {
      await this.git(...AUTHOR, 'commit', '--quiet', '--no-verify', '-m', `agent: ${title.split('\n')[0].slice(0, 72)}`);
    }
    const compare = ['diff', '--no-color', '--no-ext-diff', '--no-textconv', '--no-renames'];
    const [numbers, diff] = await Promise.all([
      this.git(...compare, '--numstat', '-z', this.info.base, 'HEAD'),
      this.git(...compare, this.info.base, 'HEAD'),
    ]);
    const files = numbers.split('\0').filter(Boolean).map((line) => {
      const [added, removed, path] = line.split('\t');
      return { path, added: Number(added) || 0, removed: Number(removed) || 0 };
    });
    return { files: files.slice(0, 500), diff: diff.length > MAX_DIFF ? `${diff.slice(0, MAX_DIFF)}\n… diff coupé` : diff };
  }

  /**
   * Ramène le travail dans le vrai projet : toujours dans une branche, et directement dans le dossier
   * si rien n'y a bougé depuis. Jamais de fusion forcée.
   */
  async keep(project) {
    const { branch, base } = this.info;
    const real = (...args) => git(['-C', project.path, ...args]);
    await real('fetch', '--quiet', '--no-tags', this.repo, `+refs/heads/${branch}:refs/heads/${branch}`);
    const manual = `Le travail est dans la branche ${branch}. Pour l’ajouter : git merge ${branch}`;
    if ((await real('rev-parse', 'HEAD')).trim() !== base) return `Le projet a avancé entre-temps. ${manual}`;
    if ((await real('status', '--porcelain', '--untracked-files=no')).trim()) return `Tu as des modifications en cours. ${manual}`;
    try {
      await real('merge', '--quiet', '--ff-only', branch);
    } catch {
      return `Git a refusé la fusion. ${manual}`;
    }
    const current = (await real('branch', '--show-current')).trim();
    return `Ajouté au projet, sur la branche ${current || 'courante'}. Pour revenir en arrière : git reset --keep ${base.slice(0, 7)}`;
  }
}
