import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

type Reply = { status?: number; tool?: string; input?: unknown };

/** Un faux serveur de modèle : l'API réelle, le SDK réel, mais des réponses choisies par le test. */
export class FakeModel {
  readonly requests: string[] = [];
  private replies: Reply[] = [];
  private gate: Promise<void> = Promise.resolve();

  private constructor(private readonly server: Server) {}

  static async start(): Promise<FakeModel> {
    const server = createServer();
    const fake = new FakeModel(server);
    server.on('request', async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      fake.requests.push(Buffer.concat(chunks).toString());
      await fake.gate;
      const { status = 200, tool, input } = fake.replies.shift() ?? { status: 400 };
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify(
          status === 200
            ? {
                id: 'msg', type: 'message', role: 'assistant', model: 'faux', stop_reason: 'tool_use',
                content: [{ type: 'tool_use', id: `call_${fake.requests.length}`, name: tool, input }],
                usage: { input_tokens: 10, output_tokens: 5 },
              }
            : { type: 'error', error: { type: 'invalid_request_error', message: 'détail interne' } },
        ),
      );
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return fake;
  }

  get url() {
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  script(...replies: Reply[]) {
    this.requests.length = 0;
    this.replies = replies;
  }

  /** Retient les réponses jusqu'à l'appel de la fonction rendue. */
  hold(): () => void {
    const { promise, resolve } = Promise.withResolvers<void>();
    this.gate = promise;
    return resolve;
  }

  stop() {
    this.server.closeAllConnections();
    this.server.close();
  }
}
