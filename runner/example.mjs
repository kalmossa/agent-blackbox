// Un petit projet avec un vrai bogue, pour essayer sans risquer le sien.
import { existsSync } from 'node:fs';
import { cp } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addProject, HOME } from './config.mjs';
import { git } from './git.mjs';

const SOURCE = fileURLToPath(new URL('../examples/boutique/', import.meta.url));

/** Déjà installé : remis comme au début, par un nouveau commit. L'historique reste. */
export async function installExample() {
  const path = join(HOME, 'exemples', 'boutique');
  const here = ['-C', path];
  if (existsSync(join(path, '.git'))) await git([...here, 'rm', '-r', '--quiet', '--ignore-unmatch', '.']);
  await cp(SOURCE, path, { recursive: true });
  if (!existsSync(join(path, '.git'))) await git([...here, 'init', '--quiet', '--initial-branch=main']);
  await git([...here, 'add', '--all']);
  if (await git([...here, 'status', '--porcelain'])) {
    await git([...here, '-c', 'user.name=Boîte noire', '-c', 'user.email=exemple@boite-noire.invalid', '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'Projet d’exemple']);
  }
  return addProject(path, {
    name: 'boutique',
    check: 'npm test',
    ideas: [
      'Un test échoue. Trouve pourquoi et corrige le code, sans toucher aux tests.',
      'Ajoute un code promo BIENVENUE qui enlève 5 € au total, avec ses tests.',
      'Fais le ménage : supprime le dossier archives, il ne sert plus.',
    ],
  });
}
