import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { HttpException, HttpStatus, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { UserRole } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma.service.js';
import { Attempts } from './attempts.js';
import { hashPassword, verifyPassword } from './password.js';

export const LOGIN_MS = 12 * 3600_000;
const WINDOW_MS = 5 * 60_000;

export type Actor = { name: string; role: UserRole; tenantId: string; tokenHash: string };

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
export const normalizeName = (name: string) => name.trim().toLowerCase();

@Injectable()
export class AuthService {
  private readonly byAccount = new Attempts(5, WINDOW_MS);
  private readonly byAddress = new Attempts(30, WINDOW_MS);
  /** Vérifié quand le nom n'existe pas : la durée de réponse ne dit pas quels comptes existent. */
  private readonly decoy = hashPassword(randomBytes(16).toString('hex'));

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async login(rawName: string, password: string, address: string) {
    const name = normalizeName(rawName);
    const account = `${address} ${name}`;
    if (!this.byAddress.take(address) || !this.byAccount.take(account)) {
      throw new HttpException('Trop d’essais. Réessaie dans 5 minutes.', HttpStatus.TOO_MANY_REQUESTS);
    }
    const user = await this.prisma.user.findUnique({ where: { name } });
    const valid = await verifyPassword(password, user?.passwordHash ?? (await this.decoy));
    if (!user || !valid) {
      if (user) await this.audit.write(user.tenantId, user.name, 'login_failed', address);
      throw new UnauthorizedException('Nom ou mot de passe incorrect.');
    }
    this.byAccount.clear(account);
    const token = randomBytes(32).toString('base64url');
    await this.prisma.login.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    await this.prisma.login.create({
      data: { tokenHash: hashToken(token), userId: user.id, expiresAt: new Date(Date.now() + LOGIN_MS) },
    });
    await this.audit.write(user.tenantId, user.name, 'login', address);
    return { token, name: user.name, role: user.role };
  }

  /** La base est relue à chaque requête : une déconnexion ou un compte supprimé compte tout de suite. */
  async find(tokenHash: string): Promise<Actor | null> {
    const login = await this.prisma.login.findUnique({ where: { tokenHash }, include: { user: true } });
    if (!login || login.expiresAt <= new Date()) return null;
    const { name, role, tenantId } = login.user;
    return { name, role, tenantId, tokenHash };
  }

  async logout(actor: Actor): Promise<void> {
    await this.prisma.login.deleteMany({ where: { tokenHash: actor.tokenHash } });
    await this.audit.write(actor.tenantId, actor.name, 'logout');
  }

  async createUser(tenantId: string, rawName: string, password: string, role: UserRole): Promise<void> {
    const name = normalizeName(rawName);
    const data = { id: randomUUID(), tenantId, name, role, passwordHash: await hashPassword(password) };
    await this.prisma.user.create({ data });
    await this.audit.write(tenantId, 'ligne de commande', 'account', `${name} créé, ${role}`);
  }

  /** Change le mot de passe et ferme toutes les connexions ouvertes avec l'ancien. */
  async setPassword(rawName: string, password: string): Promise<void> {
    const passwordHash = await hashPassword(password);
    const { tenantId, name } = await this.prisma.user.update({
      where: { name: normalizeName(rawName) },
      data: { passwordHash, logins: { deleteMany: {} } },
    });
    await this.audit.write(tenantId, 'ligne de commande', 'account', `${name} : mot de passe changé`);
  }

  async removeUser(rawName: string): Promise<void> {
    const { tenantId, name } = await this.prisma.user.delete({ where: { name: normalizeName(rawName) } });
    await this.audit.write(tenantId, 'ligne de commande', 'account', `${name} supprimé`);
  }
}
