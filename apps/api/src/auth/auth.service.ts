import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { BadRequestException, HttpException, HttpStatus, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { CONFIG, type Config } from '../config.js';
import type { User } from '../generated/prisma/client.js';
import type { UserRole } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma.service.js';
import { Attempts } from './attempts.js';
import { hashPassword, verifyPassword } from './password.js';
import { matchingStep, newSecret, base32, open, seal, totpUri } from './totp.js';

export const LOGIN_MS = 12 * 3600_000;
const WINDOW_MS = 5 * 60_000;
const RECOVERY_CODES = 8;

export type Actor = {
  userId: string;
  name: string;
  /** Droits du moment : un opérateur sans double authentification obligatoire ne peut que lire. */
  role: UserRole;
  totp: boolean;
  totpMissing: boolean;
  tenantId: string;
  tokenHash: string;
};
export type AuthConfig = Pick<Config, 'TOTP_KEY' | 'REQUIRE_TOTP'>;

const tooMany = () =>
  new HttpException('Trop d’essais. Réessaie dans 5 minutes.', HttpStatus.TOO_MANY_REQUESTS);
const normalizeCode = (code: string) => code.replace(/[\s-]/g, '').toLowerCase();

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
export const normalizeName = (name: string) => name.trim().toLowerCase();

@Injectable()
export class AuthService {
  private readonly byAccount = new Attempts(5, WINDOW_MS);
  private readonly byAddress = new Attempts(30, WINDOW_MS);
  /** Compté toutes adresses confondues : seul quelqu'un qui a déjà le mot de passe arrive ici. */
  private readonly byCode = new Attempts(5, WINDOW_MS);
  /** Vérifié quand le nom n'existe pas : la durée de réponse ne dit pas quels comptes existent. */
  private readonly decoy = hashPassword(randomBytes(16).toString('hex'));

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(CONFIG) private readonly config: AuthConfig,
  ) {}

  async login(rawName: string, password: string, address: string, code?: string) {
    const name = normalizeName(rawName);
    const account = `${address} ${name}`;
    if (!this.byAddress.take(address) || !this.byAccount.take(account)) {
      throw tooMany();
    }
    const user = await this.prisma.user.findUnique({ where: { name } });
    const valid = await verifyPassword(password, user?.passwordHash ?? (await this.decoy));
    if (!user || !valid) {
      if (user) await this.audit.write(user.tenantId, user.name, 'login_failed', address);
      throw new UnauthorizedException('Nom ou mot de passe incorrect.');
    }
    if (user.totpEnabled) {
      if (!code) throw new UnauthorizedException({ message: 'Code demandé.', step: 'totp' });
      if (!this.byCode.take(user.id)) throw tooMany();
      if (!(await this.useCode(user, code))) {
        await this.audit.write(user.tenantId, user.name, 'login_failed', `${address}, code incorrect`);
        throw new UnauthorizedException({ message: 'Code incorrect.', step: 'totp' });
      }
      this.byCode.clear(user.id);
    }
    this.byAccount.clear(account);
    const token = randomBytes(32).toString('base64url');
    await this.prisma.login.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    await this.prisma.login.create({
      data: { tokenHash: hashToken(token), userId: user.id, expiresAt: new Date(Date.now() + LOGIN_MS) },
    });
    await this.audit.write(user.tenantId, user.name, 'login', address);
    return token;
  }

  /** La base est relue à chaque requête : une déconnexion ou un compte supprimé compte tout de suite. */
  async find(tokenHash: string): Promise<Actor | null> {
    const login = await this.prisma.login.findUnique({ where: { tokenHash }, include: { user: true } });
    if (!login || login.expiresAt <= new Date()) return null;
    const { id: userId, name, role, tenantId, totpEnabled: totp } = login.user;
    const totpMissing = this.config.REQUIRE_TOTP && role === 'OPERATOR' && !totp;
    return { userId, name, role: totpMissing ? 'READER' : role, totp, totpMissing, tenantId, tokenHash };
  }

  /** Un code ne sert qu'une fois : l'écriture conditionnelle départage deux essais simultanés. */
  private async useCode(user: User, rawCode: string): Promise<boolean> {
    const code = normalizeCode(rawCode);
    if (/^\d{6}$/.test(code)) {
      const step = matchingStep(open(user.totpSecret!, this.config.TOTP_KEY), code);
      if (step === undefined) return false;
      const { count } = await this.prisma.user.updateMany({
        where: { id: user.id, totpLastStep: { lt: step } },
        data: { totpLastStep: step },
      });
      return count === 1;
    }
    const hash = hashToken(code);
    const { count } = await this.prisma.user.updateMany({
      where: { id: user.id, recoveryHashes: { has: hash } },
      data: { recoveryHashes: user.recoveryHashes.filter((h) => h !== hash) },
    });
    if (count === 1) await this.audit.write(user.tenantId, user.name, 'account', 'Code de secours utilisé');
    return count === 1;
  }

  /** Redemande le mot de passe : un navigateur laissé ouvert ne suffit pas pour lier un autre téléphone. */
  async startTotp(actor: Actor, password: string): Promise<{ secret: string; uri: string }> {
    if (!this.byCode.take(actor.userId)) throw tooMany();
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.userId } });
    if (user.totpEnabled) throw new BadRequestException('Déjà activée.');
    if (!(await verifyPassword(password, user.passwordHash))) throw new BadRequestException('Mot de passe incorrect.');
    this.byCode.clear(actor.userId);
    const secret = newSecret();
    await this.prisma.user.update({
      where: { id: user.id },
      data: { totpSecret: seal(secret, this.config.TOTP_KEY) },
    });
    return { secret: base32(secret), uri: totpUri(secret, user.name) };
  }

  /** Active après un premier code juste, et rend les codes de secours, montrés cette seule fois. */
  async confirmTotp(actor: Actor, code: string): Promise<string[]> {
    if (!this.byCode.take(actor.userId)) throw tooMany();
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.userId } });
    const step = user.totpSecret && matchingStep(open(user.totpSecret, this.config.TOTP_KEY), normalizeCode(code));
    if (user.totpEnabled || !step) throw new BadRequestException('Code incorrect.');
    const codes = Array.from({ length: RECOVERY_CODES }, () => randomBytes(8).toString('hex'));
    const { count } = await this.prisma.user.updateMany({
      where: { id: user.id, totpEnabled: false, totpSecret: user.totpSecret },
      data: { totpEnabled: true, totpLastStep: step, recoveryHashes: codes.map(hashToken) },
    });
    if (count !== 1) throw new BadRequestException('Recommence depuis le début.');
    this.byCode.clear(actor.userId);
    // Les autres navigateurs s'étaient connectés sans code.
    await this.prisma.login.deleteMany({ where: { userId: user.id, tokenHash: { not: actor.tokenHash } } });
    await this.audit.write(user.tenantId, user.name, 'account', 'Double authentification activée');
    return codes.map((c) => c.match(/.{4}/g)!.join('-'));
  }

  /** Téléphone et codes de secours perdus. En ligne de commande seulement. */
  async resetTotp(rawName: string): Promise<void> {
    const { tenantId, name } = await this.prisma.user.update({
      where: { name: normalizeName(rawName) },
      data: { totpSecret: null, totpEnabled: false, recoveryHashes: [], logins: { deleteMany: {} } },
    });
    await this.audit.write(tenantId, 'ligne de commande', 'account', `${name} : double authentification retirée`);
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
