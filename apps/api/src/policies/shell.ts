/** Une commande simple, sans les affectations ni les préfixes (`sudo`, `timeout 10`…). */
export type Command = { name: string; args: string[]; pipedFrom: string | null };

type Token = { text: string } | { op: string };

const PREFIXES = new Set(['sudo', 'env', 'time', 'timeout', 'nohup', 'xargs', 'command', 'exec', 'nice']);
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'cmd', 'powershell', 'pwsh']);

/** Un corps de heredoc est du texte (message de commit, fichier), pas une commande. */
const stripHeredocs = (source: string) =>
  source.replace(/<<-?\s*(['"]?)(\w+)\1([^\n]*)\n[\s\S]*?\n\s*\2(?=\n|$|\))/g, '$3');

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let text = '';
  let started = false;
  const flush = () => {
    if (started) tokens.push({ text });
    text = '';
    started = false;
  };
  for (let i = 0; i < source.length; i++) {
    const c = source[i]!;
    if (c === "'" || c === '"') {
      started = true;
      const end = findQuoteEnd(source, i);
      text += source.slice(i + 1, end);
      i = end;
    } else if (c === '\\' && i + 1 < source.length && /[\s"'\\$&|;<>()]/.test(source[i + 1]!)) {
      started = true;
      i++;
      if (source[i] !== '\n') text += source[i];
    } else if (c === '#' && !started) {
      while (i + 1 < source.length && source[i + 1] !== '\n') i++;
    } else if (/[;&|\n()]/.test(c)) {
      flush();
      const op = (c === '&' || c === '|') && source[i + 1] === c ? c + c : c;
      i += op.length - 1;
      tokens.push({ op });
    } else if (/\s/.test(c)) {
      flush();
    } else {
      started = true;
      text += c;
    }
  }
  flush();
  return tokens;
}

function findQuoteEnd(source: string, start: number): number {
  const quote = source[start];
  for (let i = start + 1; i < source.length; i++) {
    if (quote === '"' && source[i] === '\\') i++;
    else if (source[i] === quote) return i;
  }
  return source.length;
}

const baseName = (path: string) =>
  (path.split(/[\\/]/).at(-1) ?? path).toLowerCase().replace(/\.(exe|cmd)$/, '');

function toCommand(words: string[], pipedFrom: string | null): Command | null {
  let i = 0;
  while (i < words.length) {
    const word = words[i]!;
    const isAssignment = /^\w+=/.test(word);
    const isPrefix = PREFIXES.has(baseName(word));
    if (!isAssignment && !isPrefix) break;
    i++;
    // Options et durée du préfixe : `timeout -k 5 10 cmd`.
    if (isPrefix) while (i < words.length && /^(-|\d+[smh]?$)/.test(words[i]!)) i++;
  }
  const name = words[i];
  return name === undefined ? null : { name: baseName(name), args: words.slice(i + 1), pipedFrom };
}

/**
 * Découpe une ligne de shell en commandes simples. Volontairement approximatif : il sert à
 * repérer des actions risquées, pas à exécuter. Une commande obfusquée peut lui échapper.
 */
export function parseShell(source: string, depth = 0): Command[] {
  const commands: Command[] = [];
  let words: string[] = [];
  let pipedFrom: string | null = null;

  const end = (op: string | null) => {
    const command = toCommand(words, pipedFrom);
    words = [];
    pipedFrom = op === '|' && command ? command.name : null;
    if (!command) return;
    commands.push(command);
    const flag = SHELLS.has(command.name)
      ? command.args.findIndex((a) => /^(-\w*c|\/c|-command)$/i.test(a))
      : -1;
    if (flag >= 0 && depth < 3) {
      commands.push(...parseShell(command.args.slice(flag + 1).join(' '), depth + 1));
    }
  };

  for (const token of tokenize(stripHeredocs(source))) {
    if ('text' in token) words.push(token.text);
    else end(token.op);
  }
  end(null);
  return commands;
}
