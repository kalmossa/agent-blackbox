// Réglages de l'exécuteur. La liste des projets vit sur ce poste : l'interface ne peut ni en ajouter, ni voir leurs chemins.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';

export const HOME = process.env.BOITE_NOIRE_HOME ?? join(homedir(), '.boite-noire');
export const MISSIONS = join(HOME, 'missions');
const FILE = join(HOME, 'projets.json');
export const DEFAULT_IMAGE = 'node:24-slim';

/** @returns {{ name: string, path: string, check: string, prepare: string, image: string, ideas: string[] }[]} */
export const readProjects = () => (existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : []);

function save(projects) {
  mkdirSync(HOME, { recursive: true });
  writeFileSync(FILE, `${JSON.stringify(projects, null, 2)}\n`);
}

/** Commande de contrôle devinée : `npm test`, si le projet en a un. */
function guessCheck(path) {
  const file = join(path, 'package.json');
  if (!existsSync(file)) return '';
  return JSON.parse(readFileSync(file, 'utf8')).scripts?.test ? 'npm test' : '';
}

export function addProject(folder, { name, check, prepare = '', image = DEFAULT_IMAGE, ideas = [] } = {}) {
  const path = resolve(folder);
  if (!existsSync(join(path, '.git'))) throw new Error(`${path} n’est pas un projet Git : l’agent travaille sur une copie, faite par Git.`);
  const project = { name: name ?? basename(path), path, check: check ?? guessCheck(path), prepare, image, ideas };
  save([...readProjects().filter((p) => p.name !== project.name), project]);
  return project;
}

export function removeProject(name) {
  const projects = readProjects();
  if (!projects.some((p) => p.name === name)) throw new Error(`Aucun projet « ${name} ».`);
  save(projects.filter((p) => p.name !== name));
}
