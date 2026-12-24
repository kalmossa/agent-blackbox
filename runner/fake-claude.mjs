// Imite « claude -p » pour les tests : lit ses réglages, lance une commande par MCP, rend ce qu'il a vu.
import { readFileSync } from 'node:fs';
import { text } from 'node:stream/consumers';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const option = (name) => process.argv[process.argv.indexOf(name) + 1];
const json = (name) => JSON.parse(readFileSync(option(name), 'utf8'));
const client = new Client({ name: 'fake', version: '1' });
await client.connect(new StreamableHTTPClientTransport(new URL(json('--mcp-config').mcpServers.bac.url)));
const { tools } = await client.listTools();
const { content } = await client.callTool({ name: 'Bash', arguments: { command: 'npm test' } });
await client.close();
const result = JSON.stringify({
  tools: tools.map((t) => t.name), result: content[0].text, prompt: await text(process.stdin),
  hooks: Object.keys(json('--settings').hooks), args: option('--tools'),
});
console.log(JSON.stringify({ is_error: false, result }));
