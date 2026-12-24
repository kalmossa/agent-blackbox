// npm run project -- add <dossier> [--check "npm test"] [--prepare "npm ci"] [--image node:24-slim] | remove <nom> | list | example
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { addProject, readProjects, removeProject } from './config.mjs';
import { installExample } from './example.mjs';

const USAGE = `Usage : npm run project -- add <dossier>    les agents pourront travailler sur une copie de ce projet
          --check "npm test"        commande qui contrôle le résultat
          --prepare "npm ci"        lancée une fois au début, seule étape avec Internet
          --image node:24-slim      image Docker où tournent les commandes
        npm run project -- remove <nom>     ne supprime aucun fichier
        npm run project -- list
        npm run project -- example          installe le petit projet d’exemple, ou le remet à zéro`;

const { values, positionals: [command, target] } = parseArgs({
  allowPositionals: true,
  options: { name: { type: 'string' }, check: { type: 'string' }, prepare: { type: 'string' }, image: { type: 'string' } },
});
const show = (p) => `${p.name}\n  dossier  ${p.path}\n  contrôle ${p.check || 'aucun'}\n  image    ${p.image}`;

try {
  // npm change de dossier courant : celui de la personne est dans INIT_CWD.
  if (command === 'add' && target) console.log(show(addProject(resolve(process.env.INIT_CWD ?? '.', target), values)));
  else if (command === 'example') console.log(show(await installExample()));
  else if (command === 'list') console.log(readProjects().map(show).join('\n') || 'Aucun projet.');
  else if (command === 'remove' && target) {
    removeProject(target);
    console.log(`« ${target} » retiré. Ses fichiers n’ont pas bougé.`);
  } else throw new Error(USAGE);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
