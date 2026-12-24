export type PatchLine = { kind: ' ' | '-' | '+' | '@'; text: string };
export type PatchFile = { path: string; lines: PatchLine[] };

/** Découpe la sortie de `git diff` par fichier, sans les en-têtes que Git se destine à lui-même. */
export function parsePatch(diff: string): PatchFile[] {
  const files: PatchFile[] = [];
  let inside = false; // après « @@ » : avant, « --- a/x » n'est pas une ligne supprimée
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) {
      files.push({ path: /^diff --git "?a\/(.*?)"? "?b\//.exec(line)?.[1] ?? '', lines: [] });
      inside = false;
      continue;
    }
    const file = files.at(-1);
    if (!file) continue;
    if (line.startsWith('@@')) {
      inside = true;
      file.lines.push({ kind: '@', text: line.replace(/^@@.*?@@ ?/, '') });
    } else if (inside && /^[-+ ]/.test(line)) {
      file.lines.push({ kind: line[0] as ' ' | '-' | '+', text: line.slice(1) });
    } else if (line.startsWith('Binary files')) {
      file.lines.push({ kind: '@', text: 'Fichier binaire' });
    }
  }
  return files;
}
