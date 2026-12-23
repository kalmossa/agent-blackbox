import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { Controller, Inject, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AccessGuard, Require, TenantId } from '../auth/access.guard.js';
import { BlackboxMcp } from './mcp.server.js';

@Controller('mcp')
@UseGuards(AccessGuard)
@Require('MCP')
export class McpController {
  constructor(@Inject(BlackboxMcp) private readonly mcp: BlackboxMcp) {}

  /** Sans état : chaque requête se suffit, donc plusieurs instances de l'API peuvent répondre. */
  @Post()
  async handle(@TenantId() tenantId: string, @Req() req: Request, @Res() res: Response) {
    const server = this.mcp.create(tenantId);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => void server.close());
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  }
}
