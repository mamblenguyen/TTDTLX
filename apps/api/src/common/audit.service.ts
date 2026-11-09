import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser } from '../auth/access';
import { currentIp } from './request-context';

/** Nhật ký thao tác (audit_logs) + lịch sử bản ghi (data_versions). */
@Injectable()
export class AuditService {
  constructor(private prisma: PrismaService) {}
  async log(u: AuthUser | null, action: string, module: string, entityId: number, title?: string, snapshot?: unknown) {
    await this.prisma.auditLog.create({ data: { accountId: u?.accountId ?? 0, actorName: u?.name ?? null, actionName: action.slice(0, 30), moduleName: module.slice(0, 50), entityId, entityTitle: title?.slice(0, 255) ?? null, ipAddress: currentIp() } });
    if (snapshot !== undefined) await this.prisma.dataVersion.create({ data: { moduleName: module.slice(0, 50), entityId, actionName: action.slice(0, 30), snapshot: snapshot as any, accountId: u?.accountId ?? 0 } });
  }
}
