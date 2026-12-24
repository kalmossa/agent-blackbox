export type Inline = { kind: 'text' | 'bold' | 'code'; text: string };
export type Block = { kind: 'code'; text: string } | { kind: 'text'; parts: Inline[] };

const INLINE = /\*\*([^*\n]+)\*\*|`([^`\n]+)`/g;

function inline(text: string): Inline[] {
  const parts: Inline[] = [];
  let at = 0;
  for (const match of text.matchAll(INLINE)) {
    if (match.index > at) parts.push({ kind: 'text', text: text.slice(at, match.index) });
    parts.push(match[1] ? { kind: 'bold', text: match[1].replaceAll('`', '') } : { kind: 'code', text: match[2]! });
    at = match.index + match[0].length;
  }
  if (at < text.length) parts.push({ kind: 'text', text: text.slice(at) });
  return parts;
}

/** Gras, code et blocs de code. Jamais de HTML : le texte vient d'un agent, on ne lui fait pas confiance. */
export function rich(text: string): Block[] {
  return text.split(/^```.*\n?/m).flatMap((chunk, i): Block[] => {
    const content = chunk.replace(/^\n+|\s+$/g, '');
    if (!content) return [];
    return [i % 2 ? { kind: 'code', text: content } : { kind: 'text', parts: inline(content) }];
  });
}
