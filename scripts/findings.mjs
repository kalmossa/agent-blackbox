import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Les constats des vrais détecteurs Python, sans Kafka ni base. */
export function findingsOf(events) {
  const dir = mkdtempSync(join(tmpdir(), 'blackbox-demo-'));
  const file = join(dir, 'events.jsonl');
  try {
    writeFileSync(file, events.map((e) => JSON.stringify(e)).join('\n'));
    const code = [
      'import json, sys', 'from bench.builder import analyze', 'from blackbox_analyzer.model import Event',
      'lines = open(sys.argv[1], encoding="utf-8").read().splitlines()',
      'print("RESULT" + json.dumps([f.to_message() for f in analyze([Event.from_journal(json.loads(line)) for line in lines])]))',
    ].join('\n');
    const script = fileURLToPath(new URL('analyzer.mjs', import.meta.url));
    const { stdout, stderr } = spawnSync(process.execPath, [script, '-c', code, file], { encoding: 'utf8' });
    const line = stdout.split('\n').find((l) => l.startsWith('RESULT'));
    if (!line) throw new Error(`L'analyseur n'a rien rendu : ${stderr}`);
    return JSON.parse(line.slice('RESULT'.length)).map(({ tenantId: _, ...finding }) => finding);
  } finally {
    rmSync(dir, { recursive: true });
  }
}
