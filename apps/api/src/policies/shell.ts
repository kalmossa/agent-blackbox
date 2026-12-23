/** Une commande simple, sans les affectations ni les préfixes (`sudo`, `timeout 10`…). */
export type Command = {
  name: string;
  args: string[];
  pipedFrom: string | null;
  /** Dernier `cd` de la ligne : les chemins relatifs en partent. */
  dir: string | null;
};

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

function toCommand(words: string[]): Pick<Command, 'name' | 'args'> | null {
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
  return name === undefined ? null : { name: baseName(name), args: words.slice(i + 1) };
}

/** `S=/tmp/x; rm -rf "$S/y"` : sans la valeur de S, on ne sait pas ce qui est effacé. */
const expand = (text: string, variables: Map<string, string>) =>
  text.replace(/\$(?:\{(\w+)\}|(\w+))/g, (whole, a, b) => variables.get((a ?? b).toLowerCase()) ?? whole);

/**
 * Découpe une ligne de shell en commandes simples. Volontairement approximatif : il sert à
 * repérer des actions risquées, pas à exécuter. Une commande obfusquée peut lui échapper.
 */
export function parseShell(source: string, depth = 0): Command[] {
  const commands: Command[] = [];
  let words: string[] = [];
  let pipedFrom: string | null = null;
  let dir: string | null = null;
  const variables = new Map<string, string>();

  const end = (op: string | null) => {
    const simple = toCommand(words);
    if (!simple) {
      for (const word of words) {
        const [, name, value] = /^(\w+)=([\s\S]*)$/.exec(word) ?? [];
        if (name) variables.set(name.toLowerCase(), value ?? '');
      }
    }
    words = [];
    const command = simple && { ...simple, pipedFrom, dir };
    pipedFrom = op === '|' && command ? command.name : null;
    if (!command) return;
    commands.push(command);
    if (command.name === 'cd' && command.args[0]) dir = command.args[0];
    const flag = SHELLS.has(command.name)
      ? command.args.findIndex((a) => /^(-\w*c|\/c|-command)$/i.test(a))
      : -1;
    if (flag >= 0 && depth < 3) {
      commands.push(...parseShell(command.args.slice(flag + 1).join(' '), depth + 1));
    }
  };

  for (const token of tokenize(stripHeredocs(source))) {
    if ('text' in token) words.push(expand(token.text, variables));
    else end(token.op);
  }
  end(null);
  return commands;
}
