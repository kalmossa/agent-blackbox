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
import { PrismaService } from '../prisma.service.js';
import { type Actor, AuthService, hashToken } from './auth.service.js';

type AccessRequest = Request & { tenantId?: string; actor?: Actor };

/** SENSOR : clé d'API, écrit seulement. READER et OPERATOR : comptes, l'opérateur peut aussi décider. */
export type Access = 'SENSOR' | 'READER' | 'OPERATOR';

export const COOKIE = 'blackbox';
const ACCESS = 'access';
export const Require = (access: Access) => SetMetadata(ACCESS, access);

/**
 * Un autre site ouvert dans le navigateur ne doit pas agir à la place de la personne.
 * SameSite ne suffit pas en local : pour lui, tous les ports de 127.0.0.1 sont le même site.
 */
export function assertSameOrigin(req: Request): void {
  const origin = req.header('origin');
  if (req.method === 'GET' || !origin) return;
  if (!URL.canParse(origin) || new URL(origin).host !== req.header('host')) throw new ForbiddenException();
}

function readCookie(req: Request): string | undefined {
  const pairs = (req.header('cookie') ?? '').split(';').map((p) => p.trim());
  return pairs.find((p) => p.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
}

/** Le tenant et les droits viennent de la clé ou du compte, jamais du corps de la requête. */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(Reflector) private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AccessRequest>();
    const required = this.reflector.getAllAndOverride<Access | undefined>(ACCESS, [
      context.getHandler(),
      context.getClass(),
    ]);
    // Sans droit déclaré, on refuse : un oubli ne doit rien ouvrir.
    if (!required) throw new ForbiddenException();

    const key = req.header('x-api-key');
    if (key) {
      const found = await this.prisma.apiKey.findUnique({ where: { hash: hashToken(key) } });
      if (!found) throw new UnauthorizedException();
      if (required !== 'SENSOR') throw new ForbiddenException();
      req.tenantId = found.tenantId;
      return true;
    }

    const token = readCookie(req);
    const actor = token && (await this.auth.find(hashToken(token)));
    if (!actor) throw new UnauthorizedException();
    if (required !== 'READER' && required !== actor.role) throw new ForbiddenException();
    assertSameOrigin(req);
    req.actor = actor;
    req.tenantId = actor.tenantId;
    return true;
  }
}

const request = (context: ExecutionContext) => context.switchToHttp().getRequest<AccessRequest>();
export const TenantId = createParamDecorator((_: unknown, context: ExecutionContext) => request(context).tenantId);
export const CurrentActor = createParamDecorator((_: unknown, context: ExecutionContext) => request(context).actor);
