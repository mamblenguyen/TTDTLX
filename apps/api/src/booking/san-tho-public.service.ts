import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpException, HttpStatus, Injectable, NotFoundException, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { OfficeOnly, Public } from '../auth/decorators';
import { AuthUser } from '../auth/access';
import { jwtSecret } from '../auth/auth.service';
import { INACTIVE_STATUSES, SESSION_CATEGORIES } from '../common/constants';
import { SessionsService } from '../sessions/sessions.service';
import { AuditService } from '../common/audit.service';
import { checkSanThoToken, expDate, sanThoLinkUrl } from '../common/san-tho-link';
import { addDays, dateToDb, isDate, nowVN } from '../common/time';
import { pickLeastLoaded } from '../common/slot-pick';
import { BookingService, SETTINGS } from './booking.service';

/** Hạng mục học viên được tự đăng ký bằng link (thi thử do người sắp lịch xếp). */
export const LINK_CATS = ['san_tho', 'sa_hinh', 'duong_truong'] as const;
const GROUP_CAT = 'san_tho';
const SLOT_RE = /^\d+\|\d+\|\d{4}-\d{2}-\d{2}\|\d{2}:\d{2}\|\d{2}:\d{2}$/;
const DURATIONS = [60, 90, 120, 150, 180, 240];
const DEFAULT_MIN = 120;
const dmy = (d: string) => d.split('-').reverse().join('/');
const label = (c: string) => SESSION_CATEGORIES[c]?.[0] ?? 'Thực hành';

/**
 * Đăng ký giờ thực hành (sân thô, sa hình, DAT) bằng link riêng gửi qua thông báo/Zalo, không cần đăng nhập.
 * Mọi quy tắc dùng lại đúng của học viên đăng nhập (BookingService); hệ thống tự chọn giáo viên và xe; kết quả là đề nghị chờ duyệt.
 */
@Injectable()
export class SanThoPublicService {
  private hits = new Map<string, number[]>();
  constructor(private prisma: PrismaService, private booking: BookingService, private sessions: SessionsService, private audit: AuditService) {}

  /** Chặn gọi dồn dập theo từng link: tối đa 120 lần trong 10 phút. */
  private throttle(token: string) {
    const now = Date.now(), list = (this.hits.get(token) ?? []).filter((t) => now - t < 600_000);
    if (list.length >= 120) throw new HttpException('Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút.', HttpStatus.TOO_MANY_REQUESTS);
    list.push(now); this.hits.set(token, list);
    if (this.hits.size > 2000) for (const k of [...this.hits.keys()].slice(0, 500)) this.hits.delete(k);
  }

  private async userOf(token: string): Promise<AuthUser> {
    const bad = () => new NotFoundException('Liên kết không hợp lệ hoặc đã hết hạn. Vui lòng liên hệ trung tâm để nhận liên kết mới.');
    const r = checkSanThoToken(token, jwtSecret());
    if (!r.ok) throw bad();
    this.throttle(String(token));
    const st = await this.prisma.student.findUnique({ where: { id: r.studentId }, select: { id: true, fullName: true, status: true } });
    if (!st || INACTIVE_STATUSES.includes(st.status)) throw bad();
    return { accountId: 0, role: 'hoc_vien', entityId: st.id, name: st.fullName, username: 'thuc-hanh-link', superAdmin: false, modulePermissions: null };
  }

  private catOf(c: unknown): string {
    const cat = String(c ?? '');
    if (!(LINK_CATS as readonly string[]).includes(cat)) throw new BadRequestException('Hạng mục không đăng ký được bằng liên kết này. Vui lòng liên hệ trung tâm.');
    return cat;
  }
  /** Thời lượng buổi: sân thô theo cấu hình; sa hình/DAT mặc định 120 phút, học viên chọn được trong danh sách. */
  private async durationOf(cat: string, durIn?: unknown): Promise<number> {
    if (cat === GROUP_CAT) { const d = Number((await this.sessions.practiceConfig()).sanThoDuration); return SETTINGS.durations.includes(d) ? d : DEFAULT_MIN; }
    const d = Number(durIn);
    return DURATIONS.includes(d) && SETTINGS.durations.includes(d) ? d : DEFAULT_MIN;
  }

  async info(token: string) {
    const u = await this.userOf(token), last = u.name.trim().split(/\s+/).pop() ?? '';
    const r = await this.booking.items(u.entityId);
    const closed = (message: string) => ({ name: last, state: 'closed' as const, message, cats: [] as any[], days: [] as string[], pending: [] as any[] });
    if (r.error) return closed(r.error);
    const items = r.items as Record<string, any>;
    const cats = LINK_CATS.filter((c) => items[c]?.status === 'open').map((c) => ({ cat: c, label: label(c), note: String(items[c].note ?? ''), duration: c === GROUP_CAT ? 0 : DEFAULT_MIN, durations: c === GROUP_CAT ? [] : DURATIONS }));
    if (!cats.length) {
      const notes = LINK_CATS.filter((c) => items[c]).map((c) => `${label(c)}: ${String(items[c].note || 'chưa đăng ký được').slice(0, 300)}`);
      return closed(notes.length ? notes.join('\n') : 'Hiện chưa có hạng mục thực hành nào đăng ký được. Cần hỗ trợ xin liên hệ trung tâm.');
    }
    const today = nowVN().date, days = Array.from({ length: 14 }, (_, i) => addDays(today, i));
    const pending = (await this.booking.mine(u)).filter((x: any) => (LINK_CATS as readonly string[]).includes(x.category) && x.status === 'pending').map((x: any) => ({ id: x.id, category: x.category, label: label(x.category), date: x.to?.ngay, start: x.to?.gio_bat_dau, end: x.to?.gio_ket_thuc }));
    return { name: last, state: 'open' as const, message: '', cats, days, pending };
  }

  /** Mọi khung giờ còn trống của một ngày, theo đúng quy tắc của học viên đăng nhập (chưa gộp theo giờ). */
  private async rawSlots(u: AuthUser, cat: string, date: string, dur: number) {
    const r: any = await this.booking.slots(u, { date, duration: String(dur), hang_muc: cat });
    return { slots: (r.slots ?? []) as any[], message: String(r.message ?? '') };
  }

  /** Giờ còn trống của một ngày; mỗi khung giờ một dòng, hệ thống tự chọn giáo viên ít buổi nhất quanh ngày đó (sân thô ưu tiên buổi nhóm có sẵn để ghép). */
  async slots(token: string, catIn: unknown, date: string, durIn?: unknown) {
    const u = await this.userOf(token), cat = this.catOf(catIn);
    if (!isDate(date)) throw new BadRequestException('Ngày không hợp lệ.');
    const dur = await this.durationOf(cat, durIn), r = await this.rawSlots(u, cat, date, dur);
    const ids = [...new Set(r.slots.map((s) => Number(s.teacher)))], load = new Map<number, number>();
    if (ids.length) {
      const rows = await this.prisma.session.groupBy({ by: ['teacherId'], where: { teacherId: { in: ids }, type: 'Thực hành', date: { gte: dateToDb(addDays(date, -3)), lte: dateToDb(addDays(date, 3)) } }, _count: { _all: true } });
      for (const x of rows) if (x.teacherId) load.set(x.teacherId, x._count._all);
    }
    const byWindow = new Map<string, any[]>();
    for (const s of r.slots) { const k = `${s.start}-${s.end}`; (byWindow.get(k) ?? byWindow.set(k, []).get(k)!).push(s); }
    const items = [...byWindow.values()].map((c) => pickLeastLoaded(c, load)!).sort((a, b) => a.start.localeCompare(b.start)).map((s) => ({ slot: `${s.teacher}|${s.vehicle}|${s.date}|${s.start}|${s.end}`, start: s.start, end: s.end, group: !!s.group, night: !!s.night, teacher: s.teacher_name }));
    return { cat, date, duration: dur, message: items.length ? '' : (r.message || 'Ngày này không còn giờ trống.'), items };
  }

  async book(token: string, catIn: unknown, slotIn: unknown, durIn?: unknown) {
    const u = await this.userOf(token), cat = this.catOf(catIn), slot = String(slotIn ?? '');
    if (!SLOT_RE.test(slot)) throw new BadRequestException('Khung giờ không hợp lệ.');
    const [, , date, start] = slot.split('|');
    // Chỉ nhận khung giờ nằm đúng trong danh sách vừa tính lại (không tin dữ liệu người dùng gửi lên).
    const raw = await this.rawSlots(u, cat, date, await this.durationOf(cat, durIn));
    const offered = raw.slots.some((x) => `${x.teacher}|${x.vehicle}|${x.date}|${x.start}|${x.end}` === slot);
    if (!offered) throw new BadRequestException('Khung giờ này không còn trống. Vui lòng chọn giờ khác.');
    const dup = (await this.booking.mine(u)).some((x: any) => x.category === cat && x.status === 'pending' && x.to?.ngay === date && x.to?.gio_bat_dau === start);
    if (dup) throw new BadRequestException('Bạn đã gửi đề nghị cho khung giờ này, đang chờ duyệt.');
    try { await this.booking.createBooking(u, { hangMuc: cat, slot, reason: `Đăng ký ${label(cat).toLowerCase()} qua liên kết riêng` }); }
    catch (e: any) { if (e instanceof ForbiddenException) throw new BadRequestException(e.message); throw e; }
    await this.audit.log(u, 'create', 'dang-ky-lich', u.entityId, `Đăng ký ${label(cat).toLowerCase()} qua liên kết: ${dmy(date)} ${start}`).catch(() => undefined);
    return { message: `Đã gửi đề nghị ${label(cat).toLowerCase()} ${dmy(date)} lúc ${start}. Trung tâm sẽ duyệt và báo kết quả cho bạn.` };
  }

  /** Cho nhân viên: link của một học viên. */
  async linkFor(studentId: number) {
    const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { fullName: true } });
    if (!st) throw new NotFoundException('Không tìm thấy học viên.');
    const { url, exp } = sanThoLinkUrl(studentId, jwtSecret());
    if (!url) throw new BadRequestException('Chưa cấu hình địa chỉ website (WEB_ORIGIN) nên chưa tạo được liên kết.');
    return { url, expires: expDate(exp), text: `Chào ${st.fullName}, bạn bấm vào liên kết này để đăng ký giờ học thực hành (không cần đăng nhập, hạn đến ${dmy(expDate(exp))}): ${url}` };
  }
}

@Controller('thuc-hanh-public')
export class SanThoPublicController {
  constructor(private s: SanThoPublicService) {}
  @Public() @Get(':token') info(@Param('token') t: string) { return this.s.info(t); }
  @Public() @Get(':token/slots') slots(@Param('token') t: string, @Query('cat') c: string, @Query('date') d: string, @Query('dur') dur: string) { return this.s.slots(t, c, d, dur); }
  @Public() @Post(':token/book') book(@Param('token') t: string, @Body() b: any) { return this.s.book(t, b?.cat, b?.slot, b?.dur); }
}

@Controller('thuc-hanh-link')
export class SanThoLinkController {
  constructor(private s: SanThoPublicService) {}
  @OfficeOnly() @Get(':studentId') link(@Param('studentId', ParseIntPipe) id: number) { return this.s.linkFor(id); }
}
