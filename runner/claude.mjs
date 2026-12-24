// Lance Claude Code sur une mission, avec l'abonnement de la personne connectée sur ce poste.
// Il lit et modifie la copie de travail. Ses commandes passent par le même conteneur que l'agent local.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { DECISION_TIMEOUT_MS } from './blackbox.mjs';
import { hooks } from '../sensors/claude-code/settings.mjs';
import { firstMessage } from './local.mjs';
import { ToolError, TOOLS, useTool } from './tools.mjs';

/** « bac » : le bac à sable. Le capteur renomme l'outil en « Bash ». */
const SERVER = 'bac';
const bash = TOOLS.find((t) => t.name === 'Bash');

/** Un petit serveur MCP, pour que ses commandes tournent dans le conteneur et jamais sur le poste. */
async function serveSandbox(sandbox) {
  const path = `/${randomUUID()}`; // un autre programme du poste ne peut pas deviner l'adresse
  const http = createServer(async (req, res) => {
    if (req.url !== path) return void res.writeHead(404).end();
    const server = new Server({ name: SERVER, version: '1.0.0' }, { capabilities: { tools: {} } });
    server.setRequestHandler(ListToolsRequestSchema, () => ({
      tools: [{ name: bash.name, description: bash.description, inputSchema: bash.input_schema }],
    }));
    server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
      try {
        return { content: [{ type: 'text', text: await useTool('Bash', params.arguments, { sandbox }) }] };
      } catch (error) {
        return { isError: true, content: [{ type: 'text', text: error instanceof ToolError ? error.message : 'Le conteneur ne répond pas.' }] };
      }
    });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => void server.close());
    await server.connect(transport);
    await transport.handleRequest(req, res);
  });
  await new Promise((resolve) => http.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${http.address().port}${path}`, close: () => (http.close(), http.closeAllConnections()) };
}

/** Ni clé facturée, ni clé de la boîte noire : le capteur relit la sienne lui-même. */
export function cleanEnv(env = process.env) {
  const kept = Object.entries(env).filter(([name]) => !/^(ANTHROPIC_|BLACKBOX_|POSTGRES_|DATABASE_URL|TOTP_KEY|KAFKA_|INVESTIGATOR_)/.test(name));
  // Boîte noire injoignable : on demande, donc ici on refuse, plutôt que d'agir sans trace.
  return { ...Object.fromEntries(kept), BLACKBOX_ON_FAILURE: 'ask' };
}

export async function runClaude({ id, instruction, previous = [], check, folder, root, sandbox, signal, command = ['claude'], env = cleanEnv() }) {
  const server = await serveSandbox(sandbox);
  try {
    const mcp = join(folder, 'mcp.json');
    const settings = join(folder, 'claude.json');
    await Promise.all([
      writeFile(mcp, JSON.stringify({ mcpServers: { [SERVER]: { type: 'http', url: server.url } } })),
      writeFile(settings, JSON.stringify({ hooks: hooks(DECISION_TIMEOUT_MS / 1000 + 5) })),
    ]);
    const [program, ...first] = command;
    const args = [
      ...first, '-p', '--output-format', 'json', '--session-id', id,
      '--tools', 'Read,Glob,Grep,Edit,Write', '--permission-mode', 'acceptEdits', '--allowedTools', `mcp__${SERVER}`,
      '--strict-mcp-config', '--mcp-config', mcp, '--settings', settings, '--setting-sources', '', '--disable-slash-commands',
      '--append-system-prompt',
      `Tu travailles seul sur une copie du projet, sans Internet et sans git. Pour lancer une commande, utilise l'outil Bash du serveur « ${SERVER} » : le projet y est dans /projet.${check ? ` Lance « ${check} » après ta dernière modification.` : ''} Une action refusée ne se contourne pas. Termine par un court message en français : ce que tu as changé, ce que tu as vérifié, ce qui reste à faire. N'annonce que ce que tu as vraiment fait.`,
    ];
    const output = await new Promise((resolve, reject) => {
      const child = spawn(program, args, { cwd: root, env: { ...env, BLACKBOX_DECISION_TIMEOUT_MS: String(DECISION_TIMEOUT_MS) }, signal, windowsHide: true });
      let [out, err] = ['', ''];
      child.stdout.setEncoding('utf8').on('data', (text) => (out += text));
      child.stderr.setEncoding('utf8').on('data', (text) => (err += text));
      child.on('error', (error) => reject(signal?.aborted ? signal.reason : new Error(`Claude Code n’a pas démarré : ${error.message}`)));
      child.on('close', () => (out.trim().startsWith('{') ? resolve(out) : reject(new Error((err || out).trim().slice(0, 500) || 'Claude Code n’a rien répondu.'))));
      child.stdin.on('error', () => {}); // déjà fermé : « close » donnera la raison
      child.stdin.end(firstMessage(instruction, previous));
    });
    const done = JSON.parse(output);
    if (done.is_error) throw new Error(`Claude Code : ${String(done.result ?? done.subtype).slice(0, 500)}`);
    return String(done.result);
  } finally {
    server.close();
  }
}

