import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpException, HttpStatus, Injectable, NotFoundException, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { OfficeOnly, Public } from '../auth/decorators';
import { AuthUser } from '../auth/access';
import { jwtSecret } from '../auth/auth.service';
import { INACTIVE_STATUSES } from '../common/constants';
import { SessionsService } from '../sessions/sessions.service';
import { AuditService } from '../common/audit.service';
import { checkSanThoToken, expDate, sanThoLinkUrl } from '../common/san-tho-link';
import { addDays, dateToDb, dbToDate, isDate, nowVN } from '../common/time';
import { orderByLoad } from '../common/slot-pick';
import { BookingService, SETTINGS } from './booking.service';

/** Link công khai CHỈ cho phép đăng ký sân thô. */
const CAT = 'san_tho';
const SLOT_RE = /^\d+\|\d+\|\d{4}-\d{2}-\d{2}\|\d{2}:\d{2}\|\d{2}:\d{2}$/;
const MAX_RANGE_DAYS = 70;
const dmy = (d: string) => d.split('-').reverse().join('/');
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
const dataOf = (s: any): Record<string, any> => (s?.data && typeof s.data === 'object' && !Array.isArray(s.data) ? { ...s.data } : {});

/**
 * Đăng ký giờ SÂN THÔ bằng link riêng gửi qua thông báo/Zalo, không cần đăng nhập, có lịch của học viên như giao diện học viên.
 * Mọi quy tắc dùng lại đúng của học viên đăng nhập (BookingService); hệ thống tự chọn giáo viên và xe; kết quả là đề nghị chờ duyệt.
 */
@Injectable()
export class SanThoPublicService {
  private hits = new Map<string, number[]>();
  constructor(private prisma: PrismaService, private booking: BookingService, private sessions: SessionsService, private audit: AuditService) {}

  /** Chặn gọi dồn dập theo từng link: tối đa 240 lần trong 10 phút (xem lịch tháng/tuần gọi nhiều lần). */
  private throttle(token: string) {
    const now = Date.now(), list = (this.hits.get(token) ?? []).filter((t) => now - t < 600_000);
    if (list.length >= 240) throw new HttpException('Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút.', HttpStatus.TOO_MANY_REQUESTS);
    list.push(now); this.hits.set(token, list);
    if (this.hits.size > 2000) for (const k of [...this.hits.keys()].slice(0, 500)) this.hits.delete(k);
  }

  private async userOf(token: string): Promise<AuthUser & { classId: number | null }> {
    const bad = () => new NotFoundException('Liên kết không hợp lệ hoặc đã hết hạn. Vui lòng liên hệ trung tâm để nhận liên kết mới.');
    const r = checkSanThoToken(token, jwtSecret());
    if (!r.ok) throw bad();
    this.throttle(String(token));
    const st = await this.prisma.student.findUnique({ where: { id: r.studentId }, select: { id: true, fullName: true, status: true, classId: true } });
    if (!st || INACTIVE_STATUSES.includes(st.status)) throw bad();
    return { accountId: 0, role: 'hoc_vien', entityId: st.id, name: st.fullName, username: 'san-tho-link', superAdmin: false, modulePermissions: null, classId: st.classId };
  }

  /** Link này chỉ làm việc với sân thô: nếu client gửi hạng mục khác thì từ chối. */
  private onlySanTho(c: unknown) {
    if (c !== undefined && c !== null && c !== '' && String(c) !== CAT) throw new BadRequestException('Liên kết này chỉ đăng ký được sân thô. Các hạng mục khác vui lòng liên hệ trung tâm.');
  }
  private async duration(): Promise<number> {
    const d = Number((await this.sessions.practiceConfig()).sanThoDuration);
    return SETTINGS.durations.includes(d) ? d : 120;
  }

  async info(token: string) {
    const u = await this.userOf(token), last = u.name.trim().replace(/\s+/g, ' ');   // họ tên đầy đủ (link riêng gửi đúng người)
    const today = nowVN().date, until = addDays(today, SETTINGS.horizonDays);
    const closed = (message: string) => ({ name: last, state: 'closed' as const, message, note: '', today, until, duration: 0, pending: [] as any[] });
    const r = await this.booking.items(u.entityId);
    if (r.error) return closed(r.error);
    const it = (r.items as Record<string, any>)[CAT];
    if (!it) return closed('Chương trình của bạn không có sân thô, hoặc bạn đã báo không học sân thô. Cần thay đổi xin liên hệ trung tâm.');
    if (it.status !== 'open') return closed(String(it.note || 'Hiện chưa đăng ký được sân thô.').slice(0, 500));
    return { name: last, state: 'open' as const, message: '', note: String(it.note ?? ''), today, until, duration: await this.duration(), pending: await this.pendingList(u) };
  }

  private async pendingList(u: AuthUser) {
    return (await this.booking.mine(u)).filter((x: any) => x.category === CAT && x.status === 'pending').map((x: any) => ({ id: x.id, date: x.to?.ngay, start: x.to?.gio_bat_dau, end: x.to?.gio_ket_thuc }));
  }

  /** Lịch của chính học viên trong khoảng ngày (như trang lịch của học viên): buổi đã xếp + đề nghị sân thô đang chờ duyệt. */
  async calendar(token: string, from: string, to: string) {
    const u = await this.userOf(token);
    if (!isDate(from) || !isDate(to) || to < from) throw new BadRequestException('Khoảng ngày không hợp lệ.');
    if (daysBetween(from, to) > MAX_RANGE_DAYS) throw new BadRequestException(`Chỉ xem tối đa ${MAX_RANGE_DAYS} ngày một lần.`);
    const rows = await this.prisma.session.findMany({
      where: { date: { gte: dateToDb(from), lte: dateToDb(to) }, OR: [{ studentId: u.entityId }, { participants: { some: { studentId: u.entityId } } }, ...(u.classId ? [{ classId: u.classId, studentId: null }] : [])] },
      orderBy: [{ date: 'asc' }, { startTime: 'asc' }], take: 400,
      include: { teacher: { select: { fullName: true } }, vehicle: { select: { plateNumber: true } }, class: { select: { name: true } } },
    });
    const events = rows.map((r) => {
      const theory = r.type === 'Lý thuyết', online = theory && String(dataOf(r).mode ?? '') === 'online';
      return { id: r.id, date: dbToDate(r.date), start: r.startTime, end: r.endTime, type: r.type, category: r.category ?? '', theory, content: `${online ? 'online ' : ''}${r.content ?? ''}`.trim(), teacher_name: r.teacher?.fullName ?? '', vehicle_name: r.vehicle?.plateNumber ?? '', class_name: r.class?.name ?? '', location: r.location ?? '', pending: false };
    });
    const pending = (await this.pendingList(u)).filter((p) => p.date && p.date >= from && p.date <= to).map((p) => ({ id: -p.id, date: p.date, start: p.start, end: p.end, type: 'Thực hành', category: CAT, theory: false, content: 'Đề nghị đang chờ duyệt', teacher_name: '', vehicle_name: '', class_name: '', location: '', pending: true }));
    return { from, to, events: [...events, ...pending] };
  }

  /** Mọi khung giờ sân thô còn trống của một ngày, theo đúng quy tắc của học viên đăng nhập (chưa gộp theo giờ). */
  private async rawSlots(u: AuthUser, date: string) {
    const r: any = await this.booking.slots(u, { date, duration: String(await this.duration()), hang_muc: CAT });
    return { slots: (r.slots ?? []) as any[], message: String(r.message ?? '') };
  }

  /** Giờ còn trống của một ngày: mỗi khung giờ liệt kê TẤT CẢ giáo viên còn rảnh (buổi nhóm có sẵn trước, rồi giáo viên ít buổi hơn); học viên tự chọn giáo viên. */
  async slots(token: string, cat: unknown, date: string) {
    this.onlySanTho(cat);
    const u = await this.userOf(token);
    if (!isDate(date)) throw new BadRequestException('Ngày không hợp lệ.');
    const r = await this.rawSlots(u, date);
    const ids = [...new Set(r.slots.map((s) => Number(s.teacher)))], load = new Map<number, number>();
    if (ids.length) {
      const rows = await this.prisma.session.groupBy({ by: ['teacherId'], where: { teacherId: { in: ids }, type: 'Thực hành', date: { gte: dateToDb(addDays(date, -3)), lte: dateToDb(addDays(date, 3)) } }, _count: { _all: true } });
      for (const x of rows) if (x.teacherId) load.set(x.teacherId, x._count._all);
    }
    const byWindow = new Map<string, any[]>();
    for (const s of r.slots) { const k = `${s.start}-${s.end}`; (byWindow.get(k) ?? byWindow.set(k, []).get(k)!).push(s); }
    const items = [...byWindow.values()].sort((a, b) => a[0].start.localeCompare(b[0].start) || a[0].end.localeCompare(b[0].end)).map((c) => ({
      start: c[0].start, end: c[0].end, night: c.some((s) => !!s.night),
      options: orderByLoad(c, load).map((s) => ({ slot: `${s.teacher}|${s.vehicle}|${s.date}|${s.start}|${s.end}`, teacher: String(s.teacher_name ?? ''), group: !!s.group })),
    }));
    return { cat: CAT, date, duration: await this.duration(), message: items.length ? '' : (r.message || 'Ngày này không còn giờ trống.'), items };
  }

  async book(token: string, cat: unknown, slotIn: unknown) {
    this.onlySanTho(cat);
    const u = await this.userOf(token), slot = String(slotIn ?? '');
    if (!SLOT_RE.test(slot)) throw new BadRequestException('Khung giờ không hợp lệ.');
    const [, , date, start] = slot.split('|');
    // Chỉ nhận khung giờ nằm đúng trong danh sách vừa tính lại (không tin dữ liệu người dùng gửi lên).
    const raw = await this.rawSlots(u, date);
    if (!raw.slots.some((x) => `${x.teacher}|${x.vehicle}|${x.date}|${x.start}|${x.end}` === slot)) throw new BadRequestException('Khung giờ này không còn trống. Vui lòng chọn giờ khác.');
    if ((await this.pendingList(u)).some((x) => x.date === date && x.start === start)) throw new BadRequestException('Bạn đã gửi đề nghị cho khung giờ này, đang chờ duyệt.');
    try { await this.booking.createBooking(u, { hangMuc: CAT, slot, reason: 'Đăng ký sân thô qua liên kết riêng' }); }
    catch (e: any) { if (e instanceof ForbiddenException) throw new BadRequestException(e.message); throw e; }
    await this.audit.log(u, 'create', 'dang-ky-lich', u.entityId, `Đăng ký sân thô qua liên kết: ${dmy(date)} ${start}`).catch(() => undefined);
    return { message: `Đã gửi đề nghị sân thô ${dmy(date)} lúc ${start}. Trung tâm sẽ duyệt và báo kết quả cho bạn.` };
  }

  /** Cho nhân viên: link của một học viên. */
  async linkFor(studentId: number) {
    const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { fullName: true } });
    if (!st) throw new NotFoundException('Không tìm thấy học viên.');
    const { url, exp } = sanThoLinkUrl(studentId, jwtSecret());
    if (!url) throw new BadRequestException('Chưa cấu hình địa chỉ website (WEB_ORIGIN) nên chưa tạo được liên kết.');
    return { url, expires: expDate(exp), text: `Chào ${st.fullName}, bạn bấm vào liên kết này để đăng ký giờ học sân thô (không cần đăng nhập, hạn đến ${dmy(expDate(exp))}): ${url}` };
  }
}

@Controller('san-tho-public')
export class SanThoPublicController {
  constructor(private s: SanThoPublicService) {}
  @Public() @Get(':token') info(@Param('token') t: string) { return this.s.info(t); }
  @Public() @Get(':token/calendar') calendar(@Param('token') t: string, @Query('from') from: string, @Query('to') to: string) { return this.s.calendar(t, from, to); }
  @Public() @Get(':token/slots') slots(@Param('token') t: string, @Query('cat') c: string, @Query('date') d: string) { return this.s.slots(t, c, d); }
  @Public() @Post(':token/book') book(@Param('token') t: string, @Body() b: any) { return this.s.book(t, b?.cat, b?.slot); }
}

@Controller('san-tho-link')
export class SanThoLinkController {
  constructor(private s: SanThoPublicService) {}
  @OfficeOnly() @Get(':studentId') link(@Param('studentId', ParseIntPipe) id: number) { return this.s.linkFor(id); }
}
