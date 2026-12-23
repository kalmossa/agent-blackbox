import { createHash } from 'node:crypto';
import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { PrismaService } from '../prisma.service.js';

type TenantRequest = Request & { tenantId?: string };

export const hashApiKey = (key: string) => createHash('sha256').update(key).digest('hex');

/** Le tenant vient toujours de la clé d'API, jamais du corps de la requête. */
@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<TenantRequest>();
    const key = req.header('x-api-key');
    const tenant =
      key && (await this.prisma.tenant.findUnique({ where: { apiKeyHash: hashApiKey(key) } }));
    if (!tenant) throw new UnauthorizedException();
    req.tenantId = tenant.id;
    return true;
  }
}

export const TenantId = createParamDecorator(
  (_: unknown, context: ExecutionContext) =>
    context.switchToHttp().getRequest<TenantRequest>().tenantId,
);
