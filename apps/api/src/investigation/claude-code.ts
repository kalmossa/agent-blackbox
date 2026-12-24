import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { Desk, InvestigationError, MAX_CALLS, opening, type Outcome, SYSTEM } from './agent.js';
import type { Evidence } from './evidence.js';
import { SUBMIT, TOOLS } from './tools.js';

const NAME = 'blackbox';
const TIMEOUT_MS = 10 * 60_000;

/** Ce que `claude -p --output-format json` écrit à la fin. */
const resultSchema = z.object({
  is_error: z.boolean(),
  result: z.string().default(''),
  num_turns: z.number(),
  usage: z.object({
    input_tokens: z.number(),
    output_tokens: z.number(),
    cache_read_input_tokens: z.number().default(0),
    cache_creation_input_tokens: z.number().default(0),
  }),
  modelUsage: z.record(z.string(), z.unknown()).default({}),
});

type Options = {
  question: string;
  evidence: Evidence;
  model: string;
  /** Remplacé dans les tests. */
  command?: [string, ...string[]];
};

/**
 * La même enquête, avec Claude Code à la place de notre boucle : mêmes consignes, mêmes outils, même contrôle des preuves.
 * Il utilise l'abonnement de la personne connectée, donc aucune clé d'API. Pour un usage personnel, sur son poste.
 */
export async function investigateWithClaudeCode({ question, evidence, model, command = ['claude'] }: Options): Promise<Outcome & { model: string }> {
  const desk = new Desk(evidence);
  const path = `/${randomUUID()}`; // un autre programme du poste ne peut pas deviner l'adresse
  const http = createServer(async (req, res) => {
    if (req.url !== path) return void res.writeHead(404).end();
    const server = toolServer(desk);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => void server.close());
    await server.connect(transport);
    await transport.handleRequest(req, res);
  });
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
  const folder = await mkdtemp(join(tmpdir(), 'blackbox-'));
  try {
    const config = join(folder, 'mcp.json');
    const url = `http://127.0.0.1:${(http.address() as AddressInfo).port}${path}`;
    await writeFile(config, JSON.stringify({ mcpServers: { [NAME]: { type: 'http', url } } }));
    const output = await run(command, [
      '-p', '--model', model, '--system-prompt', SYSTEM, '--output-format', 'json', '--max-turns', String(MAX_CALLS),
      // Rien d'autre que nos outils de lecture : ni terminal, ni fichiers, ni réglages ou hooks de la personne.
      '--tools', '', '--strict-mcp-config', '--mcp-config', config, '--allowedTools', `mcp__${NAME}`,
      '--setting-sources', '', '--disable-slash-commands', '--no-session-persistence',
    ], `${opening(question, evidence)}\n\nTermine toujours par ${SUBMIT}, même si tu ne peux pas conclure.`, folder);
    const done = resultSchema.parse(JSON.parse(output));
    if (!desk.report) throw new InvestigationError(done.is_error ? done.result : 'Claude Code n’a pas rendu de rapport valable.');
    const { usage } = done;
    return {
      report: desk.report,
      trail: desk.trail,
      usage: {
        calls: done.num_turns,
        inputTokens: usage.input_tokens + usage.cache_read_input_tokens + usage.cache_creation_input_tokens,
        outputTokens: usage.output_tokens,
      },
      model: Object.keys(done.modelUsage).join(' + ') || model,
    };
  } finally {
    http.close();
    http.closeAllConnections();
    // Sous Windows, Claude Code tient parfois encore le dossier. Un reste dans les fichiers temporaires ne fausse rien.
    await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
  }
}

/** À appeler avant une série d'enquêtes : une phrase utile vaut mieux que la même panne à chaque cas. */
export async function requireLogin(command: Options['command'] = ['claude']): Promise<void> {
  const status = JSON.parse(await run(command, ['auth', 'status', '--json'], '', tmpdir())) as { loggedIn?: boolean };
  if (!status.loggedIn) throw new InvestigationError('Claude Code n’est pas connecté. Lance « claude auth login », puis recommence.');
}

function toolServer(desk: Desk): Server {
  const server = new Server({ name: NAME, version: '1.0.0' }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: TOOLS.map(({ name, description, input_schema }) => ({ name, description, inputSchema: input_schema as { type: 'object' } })),
  }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const { content, ok } = await desk.use(params.name, params.arguments ?? {});
    return { content: [{ type: 'text', text: content }], isError: !ok };
  });
  return server;
}

function run([program, ...first]: [string, ...string[]], args: string[], input: string, cwd: string): Promise<string> {
  // Une clé d'API dans l'environnement serait facturée : on la retire pour que seul l'abonnement serve.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('ANTHROPIC_')));
  return new Promise((resolve, reject) => {
    const child = spawn(program, [...first, ...args], { cwd, env, timeout: TIMEOUT_MS, windowsHide: true });
    let [out, err] = ['', ''];
    child.stdout.setEncoding('utf8').on('data', (text: string) => (out += text));
    child.stderr.setEncoding('utf8').on('data', (text: string) => (err += text));
    child.on('error', () => reject(new InvestigationError('Claude Code est introuvable : installe-le, puis lance « claude » pour te connecter.')));
    // En cas d'erreur, Claude Code écrit quand même son résultat : c'est lui qui dit pourquoi.
    child.on('close', () => (out.trim().startsWith('{') ? resolve(out) : reject(new InvestigationError((err || out).trim().slice(0, 300) || 'Claude Code n’a rien répondu.'))));
    child.stdin.on('error', () => {}); // déjà fermé : « close » donnera la raison
    child.stdin.end(input);
  });
}
