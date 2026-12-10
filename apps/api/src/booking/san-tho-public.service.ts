import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpException, HttpStatus, Injectable, NotFoundException, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { OfficeOnly, Public } from '../auth/decorators';
import { AuthUser } from '../auth/access';
import { jwtSecret } from '../auth/auth.service';
import { INACTIVE_STATUSES } from '../common/constants';
import { SessionsService } from '../sessions/sessions.service';
import { AuditService } from '../common/audit.service';
import { checkSanThoToken, expDate, sanThoLinkUrl } from '../common/san-tho-link';
import { addDays, isDate, nowVN } from '../common/time';
import { BookingService, SETTINGS } from './booking.service';

const CAT = 'san_tho';
const SLOT_RE = /^\d+\|\d+\|\d{4}-\d{2}-\d{2}\|\d{2}:\d{2}\|\d{2}:\d{2}$/;
const dmy = (d: string) => d.split('-').reverse().join('/');

/** Đăng ký sân thô bằng link riêng (gửi qua thông báo / Zalo), không cần đăng nhập. Mọi quy tắc dùng lại đúng của học viên đăng nhập; kết quả là đề nghị chờ duyệt. */
@Injectable()
export class SanThoPublicService {
  private hits = new Map<string, number[]>();
  constructor(private prisma: PrismaService, private booking: BookingService, private sessions: SessionsService, private audit: AuditService) {}

  /** Chặn gọi dồn dập theo từng link: tối đa 60 lần trong 10 phút. */
  private throttle(token: string) {
    const now = Date.now(), list = (this.hits.get(token) ?? []).filter((t) => now - t < 600_000);
    if (list.length >= 60) throw new HttpException('Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút.', HttpStatus.TOO_MANY_REQUESTS);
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
    return { accountId: 0, role: 'hoc_vien', entityId: st.id, name: st.fullName, username: 'san-tho-link', superAdmin: false, modulePermissions: null };
  }

  private async duration(): Promise<number> {
    const d = Number((await this.sessions.practiceConfig()).sanThoDuration);
    return SETTINGS.durations.includes(d) ? d : 120;
  }

  async info(token: string) {
    const u = await this.userOf(token), last = u.name.trim().split(/\s+/).pop() ?? '';
    const r = await this.booking.items(u.entityId);
    const closed = (message: string) => ({ name: last, state: 'closed' as const, message, days: [] as string[], pending: [] as any[] });
    if (r.error) return closed(r.error);
    const it = (r.items as Record<string, any>)[CAT];
    if (!it) return closed('Chương trình của bạn không có sân thô, hoặc bạn đã báo không học sân thô. Cần thay đổi xin liên hệ trung tâm.');
    if (it.status !== 'open') return closed(String(it.note || 'Hiện chưa đăng ký được sân thô.').slice(0, 500));
    const today = nowVN().date, days = Array.from({ length: 14 }, (_, i) => addDays(today, i));
    const mine = (await this.booking.mine(u)).filter((x: any) => x.category === CAT && x.status === 'pending').map((x: any) => ({ id: x.id, date: x.to?.ngay, start: x.to?.gio_bat_dau, end: x.to?.gio_ket_thuc, statusLabel: x.statusLabel }));
    return { name: last, state: 'open' as const, message: '', progress: String(it.note ?? ''), days, pending: mine, duration: await this.duration() };
  }

  /** Giờ còn trống của một ngày (đã lọc đúng quy tắc); mỗi khung giờ chỉ hiện một dòng, ưu tiên buổi nhóm đã có để ghép. */
  async slots(token: string, date: string) {
    const u = await this.userOf(token);
    if (!isDate(date)) throw new BadRequestException('Ngày không hợp lệ.');
    const r: any = await this.booking.slots(u, { date, duration: String(await this.duration()), hang_muc: CAT });
    const by = new Map<string, any>();
    for (const s of (r.slots ?? []) as any[]) {
      const k = `${s.start}-${s.end}`, cur = by.get(k);
      if (!cur || (s.group && !cur.group)) by.set(k, s);
    }
    const items = [...by.values()].sort((a, b) => a.start.localeCompare(b.start)).map((s) => ({ slot: `${s.teacher}|${s.vehicle}|${s.date}|${s.start}|${s.end}`, start: s.start, end: s.end, group: !!s.group, night: !!s.night, teacher: s.teacher_name, vehicle: s.vehicle_name }));
    return { date, message: items.length ? '' : (r.message || 'Ngày này không còn giờ trống.'), items };
  }

  async book(token: string, slotIn: unknown) {
    const u = await this.userOf(token), slot = String(slotIn ?? '');
    if (!SLOT_RE.test(slot)) throw new BadRequestException('Khung giờ không hợp lệ.');
    const [, , date, start] = slot.split('|');
    // Chỉ nhận khung giờ nằm đúng trong danh sách vừa tính lại (không tin dữ liệu người dùng gửi lên).
    const offered = ((await this.slots(token, date)).items as any[]).some((x) => x.slot === slot);
    if (!offered) throw new BadRequestException('Khung giờ này không còn trống. Vui lòng chọn giờ khác.');
    const dup = (await this.booking.mine(u)).some((x: any) => x.category === CAT && x.status === 'pending' && x.to?.ngay === date && x.to?.gio_bat_dau === start);
    if (dup) throw new BadRequestException('Bạn đã gửi đề nghị cho khung giờ này, đang chờ duyệt.');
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
  @Public() @Get(':token/slots') slots(@Param('token') t: string, @Query('date') d: string) { return this.s.slots(t, d); }
  @Public() @Post(':token/book') book(@Param('token') t: string, @Body() b: any) { return this.s.book(t, b?.slot); }
}

@Controller('san-tho-link')
export class SanThoLinkController {
  constructor(private s: SanThoPublicService) {}
  @OfficeOnly() @Get(':studentId') link(@Param('studentId', ParseIntPipe) id: number) { return this.s.linkFor(id); }
}
