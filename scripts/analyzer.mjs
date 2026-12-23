// Lance Python dans l'environnement de l'analyseur, créé au premier appel.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const windows = process.platform === 'win32';
const caller = process.env.INIT_CWD ?? process.cwd();
const cwd = fileURLToPath(new URL('../apps/analyzer', import.meta.url));
const python = resolve(cwd, windows ? '.venv/Scripts/python.exe' : '.venv/bin/python');

function run(command, args) {
  const { status, error } = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (error) throw error;
  if (status !== 0) process.exit(status ?? 1);
}

if (!existsSync(python)) run(windows ? 'py' : 'python3', ['-m', 'venv', '.venv']);
if (spawnSync(python, ['-c', 'import pytest, confluent_kafka'], { cwd }).status !== 0) {
  run(python, ['-m', 'pip', 'install', '-q', '-e', '.[dev]']);
}
// Les fichiers sont donnés depuis le dossier de la personne, pas depuis celui de l'analyseur.
run(python, process.argv.slice(2).map((arg) => (arg.endsWith('.jsonl') ? resolve(caller, arg) : arg)));
