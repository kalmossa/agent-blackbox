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
import type { KeyAccess } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma.service.js';
import { type Actor, AuthService, hashToken } from './auth.service.js';

type AccessRequest = Request & { tenantId?: string; actor?: Actor };

/**
 * SENSOR, MCP et RUNNER : clés d'API. La première écrit des événements, la deuxième laisse un agent lire,
 * la troisième reçoit les missions.
 * READER et OPERATOR : comptes, l'opérateur peut aussi décider.
 */
export type Access = KeyAccess | 'READER' | 'OPERATOR';

export const COOKIE = 'blackbox';
const ACCESS = 'access';
const USE_PRECISION_MS = 60_000;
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

/** Les clients MCP envoient la clé dans l'en-tête standard, le capteur dans x-api-key. */
const readKey = (req: Request) => req.header('x-api-key') ?? /^Bearer (.+)$/i.exec(req.header('authorization') ?? '')?.[1];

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

    const key = readKey(req);
    if (key) {
      const found = await this.prisma.apiKey.findUnique({ where: { hash: hashToken(key) } });
      if (!found) throw new UnauthorizedException();
      if (required !== found.access) throw new ForbiddenException();
      if (found.access === 'MCP') await this.markUsed(found);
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

  /** Une clé inutilisée se repère, donc se supprime. À la minute près, pour ne pas écrire à chaque appel. */
  private async markUsed({ hash, lastUsedAt }: { hash: string; lastUsedAt: Date | null }) {
    const now = new Date();
    if (lastUsedAt && now.getTime() - lastUsedAt.getTime() < USE_PRECISION_MS) return;
    await this.prisma.apiKey.updateMany({ where: { hash }, data: { lastUsedAt: now } });
  }
}

const request = (context: ExecutionContext) => context.switchToHttp().getRequest<AccessRequest>();
export const TenantId = createParamDecorator((_: unknown, context: ExecutionContext) => request(context).tenantId);
export const CurrentActor = createParamDecorator((_: unknown, context: ExecutionContext) => request(context).actor);
