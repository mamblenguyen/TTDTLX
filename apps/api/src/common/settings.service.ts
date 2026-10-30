import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser } from '../auth/access';

/** Tùy chọn hệ thống (tương đương get_option/update_option của WordPress). Mỗi lần ghi là một phiên bản trong data_versions → có lịch sử. */
@Injectable()
export class SettingsService {
  constructor(private prisma: PrismaService) {}
  private mod = (key: string) => ('option:' + key).slice(0, 50);
  async get<T = unknown>(key: string, fallback: T | null = null): Promise<T | null> {
    const row = await this.prisma.dataVersion.findFirst({ where: { moduleName: this.mod(key) }, orderBy: { id: 'desc' } });
    return row ? ((row.snapshot as unknown as T) ?? fallback) : fallback;
  }
  async set(u: AuthUser | null, key: string, value: unknown) {
    await this.prisma.dataVersion.create({ data: { moduleName: this.mod(key), entityId: 0, actionName: 'set', snapshot: value as any, accountId: u?.accountId ?? 0 } });
  }
}
