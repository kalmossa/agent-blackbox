export type DiffLine = { kind: ' ' | '-' | '+'; text: string };

const CONTEXT = 3;

/** Compare deux extraits en gardant leur début et leur fin communs. Suffisant pour une modification ciblée. */
export function diff(before: string, after: string): DiffLine[] {
  const a = before.split('\n');
  const b = after.split('\n');
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a.at(-1 - end) === b.at(-1 - end)) end += 1;

  const lines = (kind: DiffLine['kind'], texts: string[]) => texts.map((text) => ({ kind, text }));
  return [
    ...lines(' ', a.slice(Math.max(0, start - CONTEXT), start)),
    ...lines('-', a.slice(start, a.length - end)),
    ...lines('+', b.slice(start, b.length - end)),
    ...lines(' ', a.slice(a.length - end, a.length - end + CONTEXT)),
  ];
}
