import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma.service.js';

export type AuditAction = 'login' | 'login_failed' | 'logout' | 'approval' | 'policy' | 'account' | 'investigation' | 'mission';

/** Qui a fait quoi dans la boîte noire elle-même. */
@Injectable()
export class AuditService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async write(tenantId: string, actor: string, action: AuditAction, detail = ''): Promise<void> {
    await this.prisma.auditEntry.create({ data: { id: randomUUID(), tenantId, actor, action, detail } });
  }

  list(tenantId: string) {
    return this.prisma.auditEntry.findMany({
      where: { tenantId },
      orderBy: { at: 'desc' },
      take: 100,
      omit: { tenantId: true },
    });
  }
}
