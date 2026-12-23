#!/usr/bin/env node
// Importe des sessions Claude Code passées : npm run import -- <fichier.jsonl | dossier> [--last N] [--out fichier]
import { appendFileSync, createReadStream, existsSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { eventsFromRows } from './transcript.mjs';

const MAX_EVENTS = 200;
const MAX_BYTES = 2_000_000;

export async function* readRows(file) {
  for await (const line of createInterface({ input: createReadStream(file), crlfDelay: Infinity })) {
    // Les gros fichiers contiennent surtout des lignes internes : on évite de les décoder.
    if (!line.includes('"type":"user"') && !line.includes('"type":"assistant"')) continue;
    try {
      yield JSON.parse(line);
    } catch {
      // Dernière ligne en cours d'écriture par une session ouverte.
    }
  }
}

export async function loadEvents(file) {
  const rows = [];
  for await (const row of readRows(file)) rows.push(row);
  return [...eventsFromRows(rows, basename(file, '.jsonl'))];
}

export function listTranscripts(target, last = Infinity) {
  const path = resolve(target);
  if (statSync(path).isFile()) return [path];
  return readdirSync(path)
    .filter((name) => name.endsWith('.jsonl'))
    .map((name) => join(path, name))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
    .slice(0, last);
}

function* batches(events) {
  let batch = [];
  let bytes = 0;
  for (const event of events) {
    const size = Buffer.byteLength(JSON.stringify(event));
    if (batch.length > 0 && (batch.length >= MAX_EVENTS || bytes + size > MAX_BYTES)) {
      yield batch;
      batch = [];
      bytes = 0;
    }
    batch.push(event);
    bytes += size;
  }
  if (batch.length > 0) yield batch;
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { last: { type: 'string', default: '10' }, out: { type: 'string' } },
  });
  if (positionals.length !== 1) {
    console.error('Usage : npm run import -- <fichier.jsonl | dossier> [--last N] [--out fichier]');
    process.exit(1);
  }
  // Pour le banc d'essai : rien n'est envoyé. Le fichier contient la session brute, secrets compris.
  if (values.out) writeFileSync(values.out, '');
  const envFile = new URL('../../.env', import.meta.url);
  if (existsSync(envFile)) process.loadEnvFile(envFile);

  for (const file of listTranscripts(positionals[0], Number(values.last))) {
    const events = await loadEvents(file);
    if (values.out) {
      for (const event of events) appendFileSync(values.out, `${JSON.stringify(event)}\n`);
      continue;
    }
    for (const batch of batches(events)) {
      const res = await fetch(`${process.env.BLACKBOX_URL}/v1/events/batch`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': process.env.BLACKBOX_API_KEY ?? '' },
        body: JSON.stringify({ events: batch }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} : ${(await res.text()).slice(0, 300)}`);
    }
    console.log(`${basename(file)} : ${events.length} événements`);
  }
}

if (process.argv[1] && import.meta.filename === resolve(process.argv[1])) await main();
