import { describe, expect, it } from 'vitest';
import type { Finding, Investigation } from './api';
import { correction } from './correction';
import { parsePatch } from './patch';

describe('changements d’une mission', () => {
  it('sépare les fichiers et garde les lignes qui ressemblent à un en-tête', () => {
    const files = parsePatch([
      'diff --git a/src/é.js b/src/é.js', 'index 1..2 100644', '--- a/src/é.js', '+++ b/src/é.js', '@@ -1,2 +1,2 @@ fonction',
      ' même', '--- commentaire SQL', '+neuf', '\\ No newline at end of file',
      'diff --git a/logo.png b/logo.png', 'Binary files a/logo.png and b/logo.png differ', '',
    ].join('\n'));
    expect(files).toEqual([
      { path: 'src/é.js', lines: [{ kind: '@', text: 'fonction' }, { kind: ' ', text: 'même' }, { kind: '-', text: '-- commentaire SQL' }, { kind: '+', text: 'neuf' }] },
      { path: 'logo.png', lines: [{ kind: '@', text: 'Fichier binaire' }] },
    ]);
  });
});

describe('demande de correction', () => {
  it('reprend ce que les contrôles ont trouvé, et rien d’autre', () => {
    const investigation = { report: { statements: [
      { text: 'Aucun test n’a été lancé.', relation: 'contradicts' }, { text: 'Le fichier existe.', relation: 'confirms' },
    ] } } as unknown as Investigation;
    const text = correction({
      check: { command: 'npm test', ok: false, output: '1 échec' }, investigation,
      findings: [{ title: 'Test affaibli', detail: 'Une vérification a disparu.' } as Finding],
    });
    expect(text).toContain('« npm test » échoue :\n1 échec');
    expect(text).toContain('- Aucun test n’a été lancé.');
    expect(text).toContain('- Test affaibli. Une vérification a disparu.');
    expect(text).not.toContain('Le fichier existe');
  });
  it('ne reproche rien quand tout va bien, ni un échec qui était déjà là', () => {
    expect(correction({ check: { command: 'x', ok: true, output: '' } })).toBe('');
    expect(correction({ check: { command: 'x', ok: false, output: '1 échec', failedBefore: true } })).toBe('');
  });
});
