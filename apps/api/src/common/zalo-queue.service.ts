import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, Logger, NotFoundException, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from './settings.service';
import { AuditService } from './audit.service';
import { CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser, isOffice } from '../auth/access';
import { QueueItem, QueueReason, REASON_LABEL, SOON_MINUTES, composeZaloText, isOverdue, mergeItems, minutesToNext, normChannel, zaloChatLink } from './zalo-queue';
import { addDays, dateToDb, dbToDate, nowVN } from './time';

const vn = (d: Date) => new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
const startOfVnDay = () => { const n = new Date(Date.now() + 7 * 3600e3); return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate()) - 7 * 3600e3); };

/** Hàng đợi "Cần báo Zalo": tin cho học viên không dùng app để người sắp lịch báo tay. Mỗi học viên một dòng đang chờ, tin mới được gộp vào. */
@Injectable()
export class ZaloQueueService {
  private log = new Logger('ZaloQueue');
  constructor(private prisma: PrismaService, private settings: SettingsService, private audit: AuditService) {}

  /** Thêm tin vào hàng đợi (không ném lỗi: không được làm hỏng nghiệp vụ gọi vào). */
  async enqueue(studentId: number, reason: QueueReason, it: Omit<QueueItem, 'at'>): Promise<void> {
    try {
      const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { ownerId: true, branchId: true } });
      if (!st) return;
      const item: QueueItem = { ...it, title: it.title.slice(0, 255), message: it.message.slice(0, 1000), at: new Date().toISOString() };
      const open = await this.prisma.zaloTask.findFirst({ where: { studentId, status: 'pending' }, orderBy: { id: 'desc' } });
      if (open) {
        const prev = (open.items as unknown as QueueItem[]) ?? [], items = mergeItems(prev, item);
        if (items !== prev) await this.prisma.zaloTask.update({ where: { id: open.id }, data: { items: items as any, reason: reason === 'zns_failed' ? reason : open.reason } });
      } else await this.prisma.zaloTask.create({ data: { studentId, ownerId: st.ownerId ?? 0, branchId: st.branchId, reason, items: [item] as any } });
    } catch (e: any) { this.log.warn('Không thêm được vào hàng đợi báo Zalo: ' + (e?.message ?? e)); }
  }

  private async center() { return String(((await this.settings.get<Record<string, any>>('dtlx_qldt_notify_settings')) ?? {}).contact_center_name ?? '').trim(); }

  /** Số việc đang chờ (cho huy hiệu trên menu). */
  async pendingCount(): Promise<number> { return this.prisma.zaloTask.count({ where: { status: 'pending' } }); }

  async list(u: AuthUser, q: { status?: string; mine?: string }) {
    if (!isOffice(u)) throw new ForbiddenException('Không có quyền.');
    const status = ['pending', 'done', 'skipped'].includes(String(q.status)) ? String(q.status) : 'pending';
    const where: any = { status, ...(q.mine === '1' && u.role === 'sap_lich' ? { ownerId: { in: [0, u.entityId] } } : {}) };
    const [rows, center] = await Promise.all([this.prisma.zaloTask.findMany({ where, orderBy: status === 'pending' ? { createdAt: 'asc' } : { updatedAt: 'desc' }, take: 200 }), this.center()]);
    const ids = rows.map((r) => r.studentId), students = new Map((await this.prisma.student.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true, phone: true, profileCode: true, classId: true, owner: { select: { fullName: true } } } })).map((s) => [s.id, s]));
    const now = new Date(), next = status === 'pending' ? await this.nextSessions(ids, [...students.values()]) : new Map<number, number | null>();
    const items = rows.map((r) => {
      const s = students.get(r.studentId), list = (r.items as unknown as QueueItem[]) ?? [];
      return { id: r.id, studentId: r.studentId, name: s?.fullName ?? '(đã xóa)', code: s?.profileCode ?? '', phone: s?.phone ?? '', owner: s?.owner?.fullName ?? '', reason: r.reason, reasonLabel: REASON_LABEL[r.reason as QueueReason] ?? r.reason, status: r.status, link: zaloChatLink(s?.phone), count: list.length, text: composeZaloText(s?.fullName ?? '', list, center), at: vn(r.createdAt), doneAt: r.doneAt ? vn(r.doneAt) : '', note: r.note ?? '', nextIn: next.get(r.studentId) ?? null, overdue: r.status === 'pending' && (isOverdue(r.createdAt, now) || (next.get(r.studentId) ?? Infinity) <= SOON_MINUTES) };
    });
    return { items, summary: await this.summary() };
  }

  /** Số phút tới buổi học gần nhất (hôm nay/ngày mai) của từng học viên: buổi cá nhân, buổi có tên trong danh sách, hoặc buổi của lớp. */
  private async nextSessions(ids: number[], students: { id: number; classId: number | null }[]) {
    const out = new Map<number, number | null>(); if (!ids.length) return out;
    const n = nowVN(), tomorrow = addDays(n.date, 1), classIds = [...new Set(students.map((s) => s.classId).filter(Boolean))] as number[];
    const rows = await this.prisma.session.findMany({ where: { date: { in: [dateToDb(n.date), dateToDb(tomorrow)] }, OR: [{ studentId: { in: ids } }, { participants: { some: { studentId: { in: ids } } } }, ...(classIds.length ? [{ classId: { in: classIds } }] : [])] }, select: { date: true, startTime: true, classId: true, studentId: true, participants: { select: { studentId: true } } } });
    for (const st of students) {
      const mine = rows.filter((r) => r.studentId === st.id || r.participants.some((p) => p.studentId === st.id) || (!r.studentId && r.classId && r.classId === st.classId)).map((r) => ({ date: dbToDate(r.date), start: r.startTime }));
      out.set(st.id, minutesToNext(mine, n.date, tomorrow, n.minutes));
    }
    return out;
  }

  /** Báo cáo trong ngày: số đang chờ, đã báo, bỏ qua, quá hạn. */
  async summary() {
    const since = startOfVnDay(), [pending, done, skipped, old] = await Promise.all([
      this.prisma.zaloTask.count({ where: { status: 'pending' } }),
      this.prisma.zaloTask.count({ where: { status: 'done', doneAt: { gte: since } } }),
      this.prisma.zaloTask.count({ where: { status: 'skipped', doneAt: { gte: since } } }),
      this.prisma.zaloTask.count({ where: { status: 'pending', createdAt: { lt: new Date(Date.now() - 2 * 3600e3) } } }),
    ]);
    return { pending, doneToday: done, skippedToday: skipped, overdue: old };
  }

  private async close(u: AuthUser, id: number, status: 'done' | 'skipped', note: string) {
    if (!isOffice(u)) throw new ForbiddenException('Không có quyền.');
    if (status === 'skipped' && !note.trim()) throw new BadRequestException('Nhập lý do bỏ qua.');
    const r = await this.prisma.zaloTask.updateMany({ where: { id, status: 'pending' }, data: { status, doneBy: u.entityId, doneAt: new Date(), note: note.trim().slice(0, 255) || null } });
    if (!r.count) throw new NotFoundException('Việc này không còn chờ xử lý (có thể người khác đã báo).');
    await this.audit.log(u, 'update', 'bao-zalo', id, status === 'done' ? 'Đã báo khách qua Zalo' : 'Bỏ qua báo Zalo: ' + note.trim().slice(0, 100));
    return { ok: true, pending: await this.pendingCount() };
  }
  done(u: AuthUser, id: number, note = '') { return this.close(u, id, 'done', note); }
  /** Ghi nhận đã báo cho nhiều học viên một lượt: chỉ đóng đúng các việc được gửi lên (không đóng tin mới đến sau khi mở trang). */
  async doneMany(u: AuthUser, idsIn: unknown) {
    if (!isOffice(u)) throw new ForbiddenException('Không có quyền.');
    const ids = [...new Set((Array.isArray(idsIn) ? idsIn : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 500);
    if (!ids.length) throw new BadRequestException('Chưa có việc nào để ghi nhận.');
    const r = await this.prisma.zaloTask.updateMany({ where: { id: { in: ids }, status: 'pending' }, data: { status: 'done', doneBy: u.entityId, doneAt: new Date() } });
    if (r.count) await this.audit.log(u, 'update', 'bao-zalo', 0, `Đã báo khách qua Zalo (${r.count} học viên một lượt)`);
    return { ok: true, count: r.count, pending: await this.pendingCount(), message: r.count ? `Đã ghi nhận đã báo ${r.count} học viên.` : 'Các việc này không còn chờ xử lý.' };
  }
  skip(u: AuthUser, id: number, note: string) { return this.close(u, id, 'skipped', note); }

  /** Đặt kênh nhận tin của học viên (auto | zalo | app). */
  async setChannel(u: AuthUser, studentId: number, channel: unknown) {
    if (!isOffice(u)) throw new ForbiddenException('Không có quyền.');
    const c = normChannel(channel), r = await this.prisma.student.updateMany({ where: { id: studentId }, data: { contactChannel: c } });
    if (!r.count) throw new NotFoundException('Không tìm thấy học viên.');
    await this.audit.log(u, 'update', 'hoc-vien', studentId, 'Kênh nhận tin: ' + c);
    return { ok: true, channel: c };
  }
}

@Controller('zalo-tasks')
export class ZaloQueueController {
  constructor(private s: ZaloQueueService) {}
  @Get() @StaffOnly() list(@CurrentUser() u: AuthUser, @Query() q: any) { return this.s.list(u, q); }
  @Get('count') @StaffOnly() async count() { return { pending: await this.s.pendingCount() }; }
  @Post('done-all') @StaffOnly() doneAll(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.doneMany(u, b?.ids); }
  @Post(':id/done') @StaffOnly() done(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.done(u, id, String(b?.note ?? '')); }
  @Post(':id/skip') @StaffOnly() skip(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.skip(u, id, String(b?.note ?? '')); }
  @Post('channel/:studentId') @StaffOnly() channel(@CurrentUser() u: AuthUser, @Param('studentId', ParseIntPipe) id: number, @Body() b: any) { return this.s.setChannel(u, id, b?.channel); }
}
