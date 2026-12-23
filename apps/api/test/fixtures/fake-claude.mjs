// Imite « claude -p » : lit la configuration MCP, appelle les outils, écrit le même résultat final.
import { readFileSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

if (process.env.ANTHROPIC_API_KEY) throw new Error('Une clé facturée a été transmise.');
const config = JSON.parse(readFileSync(process.argv[process.argv.indexOf('--mcp-config') + 1], 'utf8'));
const calls = JSON.parse(process.env.FAKE_CALLS);
const client = new Client({ name: 'fake', version: '1' });
await client.connect(new StreamableHTTPClientTransport(new URL(config.mcpServers.blackbox.url)));
const answers = [];
for (const [name, input] of calls) answers.push((await client.callTool({ name, arguments: input })).content[0].text);
await client.close();
console.log(
  JSON.stringify({
    is_error: false, result: answers.join('\n'), num_turns: calls.length,
    usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100 }, modelUsage: { 'claude-test': {} },
  }),
);
