import { createHash } from 'node:crypto';
import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { Role } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma.service.js';

type TenantRequest = Request & { tenantId?: string };

export const hashApiKey = (key: string) => createHash('sha256').update(key).digest('hex');

const ROLE = 'role';
export const RequireRole = (role: Role) => SetMetadata(ROLE, role);

/** Le tenant et le rôle viennent toujours de la clé d'API, jamais du corps de la requête. */
@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(Reflector) private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<TenantRequest>();
    const key = req.header('x-api-key');
    const found = key && (await this.prisma.apiKey.findUnique({ where: { hash: hashApiKey(key) } }));
    if (!found) throw new UnauthorizedException();
    const role = this.reflector.getAllAndOverride<Role | undefined>(ROLE, [
      context.getHandler(),
      context.getClass(),
    ]);
    // Sans rôle déclaré, on refuse : un oubli ne doit rien ouvrir.
    if (found.role !== role) throw new ForbiddenException();
    req.tenantId = found.tenantId;
    return true;
  }
}

export const TenantId = createParamDecorator(
  (_: unknown, context: ExecutionContext) =>
    context.switchToHttp().getRequest<TenantRequest>().tenantId,
);
