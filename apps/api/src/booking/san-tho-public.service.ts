import { PickupRouteService } from '../sessions/pickup-route.service';
import { publicOrigin } from '../common/tin-text';
import { PickupKind } from '../common/pickup';
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpException, HttpStatus, Injectable, NotFoundException, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { zaloOaFollowUrl, zaloOaUrl } from '../common/zalo-oa-box';
import { PrismaService } from '../prisma/prisma.service';
import { OfficeOnly, Public } from '../auth/decorators';
import { AuthUser } from '../auth/access';
import { jwtSecret } from '../auth/auth.service';
import { INACTIVE_STATUSES } from '../common/constants';
import { SessionsService } from '../sessions/sessions.service';
import { AuditService } from '../common/audit.service';
import { SettingsService } from '../common/settings.service';
import { checkSanThoToken, expDate, makeSanThoToken, sanThoLinkUrl } from '../common/san-tho-link';
import { addDays, dateToDb, dbToDate, isDate, nowVN } from '../common/time';
import { orderByLoad } from '../common/slot-pick';
import { SAN_THO_BLOCKS } from '../common/practice';
import { CAU_CHO_120_GIO, daChuyenDat, duSanTho, mienSanTho, sanThoToiDa, sanThoToiThieu } from '../common/san-tho-dat';
import { khoaOf } from '../common/khoa-info';
import { emitRegistration } from '../common/hook-bus';
import { BookingService, SETTINGS } from './booking.service';
import { CAU_CHUA_DOI_CHIEU, freshGoc } from '../common/sheet-goc';
import { DEMO_TOKEN, demoBook, demoBookMany, demoBookParts, demoCalendar, demoChonTiep, demoDays, demoInfo, demoSlots } from './link-demo';

/** Link công khai: đăng ký sân thô, sa hình (cảm ứng), DAT; ghép rước xe ở ghep-ruoc-public.service.ts. */
import { WeekCfg, bookingWindow, weekStart, weeksIn, windowFromExp, THU_LABEL } from '../common/week-booking';
const CAT = 'san_tho';
/** Các hạng mục đăng ký được bằng link riêng; mỗi hạng mục một trang (san_tho: nhóm tối đa 3; sa_hinh: một kèm một; duong_truong: DAT). Cả ba dùng 3 khối giờ cố định. */
export const LINK_CATS: Record<string, { label: string; page: string; title: string }> = {
  san_tho: { label: 'sân thô', page: 'dang-ky-san-tho', title: 'Đăng ký giờ học sân thô' },
  sa_hinh: { label: 'sa hình (cảm ứng)', page: 'dang-ky-sa-hinh', title: 'Đăng ký giờ học sa hình' },
  duong_truong: { label: 'DAT', page: 'dang-ky-dat', title: 'Đăng ký giờ học DAT' },
};
/** Trang công khai "Chọn tiếp": chọn học thêm sân thô hoặc đăng ký DAT. */
export const CHON_TIEP_PAGE = 'chon-tiep';
const num = (v: unknown) => Number(String(v ?? '').replace(',', '.')) || 0;   // số hiển thị dùng dấu phẩy
const SLOT_RE = /^\d+\|\d+\|\d{4}-\d{2}-\d{2}\|\d{2}:\d{2}\|\d{2}:\d{2}$/;
const MAX_RANGE_DAYS = 70;
const DAYS_PER_PAGE = 14;
const MAX_DAYS_RANGE = 42;
const MAX_BATCH = 10;
const MAX_TRIES = 20;
const PART_LABEL: Record<string, string> = { sang: 'sáng', chieu: 'chiều', toi: 'tối' };
const BLOCKS = SAN_THO_BLOCKS.map((b) => ({ start: b.start, end: b.end }));
const PARTS: Record<string, (t: string) => boolean> = Object.fromEntries(SAN_THO_BLOCKS.map((b) => [b.key, (t: string) => t === b.start]));
const dmy = (d: string) => d.split('-').reverse().join('/');
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
const dataOf = (s: any): Record<string, any> => (s?.data && typeof s.data === 'object' && !Array.isArray(s.data) ? { ...s.data } : {});

/**
 * Đăng ký giờ SÂN THÔ bằng link riêng gửi qua thông báo/Zalo, không cần đăng nhập, có lịch của học viên như giao diện học viên.
 * Mọi quy tắc dùng lại đúng của học viên đăng nhập (BookingService); hệ thống tự chọn giáo viên và xe; kết quả là đề nghị chờ duyệt.
 */
export interface LinkN8n { url: string; t: string; han: string; state: 'open' | 'closed'; message: string; da_hoc: number; da_xep: number; can: number; tien_do?: string; /** Chỉ sân thô. */ toi_thieu?: number; toi_da?: number; da_chuyen_dat?: boolean; ngay_mo?: string }

@Injectable()
export class SanThoPublicService {
  private hits = new Map<string, number[]>();
  constructor(private prisma: PrismaService, private booking: BookingService, private sessions: SessionsService, private audit: AuditService, private settings: SettingsService, private route: PickupRouteService) {}

  /** Hạng mục link → loại rước (chỉ sân thô và cảm ứng có rước; sa hình, DAT không rước). */
  private kindOfCat(cat: string): PickupKind | null { return cat === 'san_tho' ? 'san_tho' : cat === 'cam_ung' ? 'cam_ung' : null; }
  /** Nhãn "Có xe đưa đón" cho các khung (học viên tỉnh); null = không thuộc diện rước hoặc hạng mục không rước. */
  async coXeFor(studentId: number, cat: string, slots: { date: string; start: string; end: string }[]) {
    const kind = this.kindOfCat(cat);
    return kind && slots.length ? this.route.coXeDuaDon(studentId, kind, slots).catch(() => null) : null;
  }
  /** Cảnh báo rước cho học viên tỉnh khi đặt buổi (không chặn). */
  async ruocCanhBao(studentId: number, cat: string, date: string, start: string | null, end: string | null) {
    return this.route.canhBao(studentId, { kind: this.kindOfCat(cat), date, start, end }).catch(() => ({ can_ruoc: false, co_chuyen: null, co_chuyen_ve: null, loi_nhan: null }));
  }
  /**
   * Gửi kèm `request_id` (n8n): gửi lặp cùng request_id trả đúng kết quả lần đầu (kể cả `ruoc_canh_bao`), không đặt lại.
   * Không có request_id: chạy bình thường (trang web của học viên).
   */
  async withRequestId<T>(requestId: unknown, endpoint: string, run: () => Promise<T>): Promise<T> {
    const rid = String(requestId ?? '').trim();
    if (!rid) return run();
    if (!/^[\w.:-]{6,100}$/.test(rid)) throw new BadRequestException('request_id không hợp lệ (6–100 ký tự chữ, số, - _ . :).');
    try { await this.prisma.n8nRequest.create({ data: { requestId: rid, endpoint } }); }
    catch {
      const old = await this.prisma.n8nRequest.findUnique({ where: { requestId: rid } });
      if (old && old.endpoint === endpoint && old.status > 0) return old.response as T;
      throw new ConflictException('Yêu cầu này đang được xử lý hoặc request_id đã dùng cho việc khác.');
    }
    try { const body = await run(); await this.prisma.n8nRequest.update({ where: { requestId: rid }, data: { status: 200, response: body as any } }); return body; }
    catch (e) { await this.prisma.n8nRequest.delete({ where: { requestId: rid } }).catch(() => undefined); throw e; }
  }

  /** Chặn gọi dồn dập theo từng link: tối đa 240 lần trong 10 phút (xem lịch tháng/tuần gọi nhiều lần). */
  private throttle(token: string) {
    const now = Date.now(), list = (this.hits.get(token) ?? []).filter((t) => now - t < 600_000);
    if (list.length >= 240) throw new HttpException('Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút.', HttpStatus.TOO_MANY_REQUESTS);
    list.push(now); this.hits.set(token, list);
    if (this.hits.size > 2000) for (const k of [...this.hits.keys()].slice(0, 500)) this.hits.delete(k);
  }

  private async userOf(token: string): Promise<AuthUser & { classId: number | null; linkExp?: string; hoSoThu: boolean }> {
    const bad = () => new NotFoundException('Liên kết không hợp lệ hoặc đã hết hạn. Bạn nhắn Zalo cho trung tâm để nhận liên kết mới.');
    const r = checkSanThoToken(token, jwtSecret());
    if (!r.ok) throw bad();
    this.throttle(String(token));
    const st = await this.prisma.student.findUnique({ where: { id: r.studentId }, select: { id: true, fullName: true, status: true, classId: true, data: true } });
    if (!st || INACTIVE_STATUSES.includes(st.status)) throw bad();
    return { hoSoThu: (st.data as any)?.hoSoThu === true, accountId: 0, role: 'hoc_vien', entityId: st.id, name: st.fullName, username: 'san-tho-link', superAdmin: false, modulePermissions: null, classId: st.classId, linkExp: expDate(r.exp) };
  }

  /** Hạng mục của lần gọi (mặc định sân thô); hạng mục chưa có trang đăng ký bằng link thì từ chối. */
  private catOf(c: unknown): string {
    const v = c === undefined || c === null || c === '' ? CAT : String(c);
    if (!LINK_CATS[v]) throw new BadRequestException('Nội dung học này chưa đăng ký được qua liên kết. Vui lòng liên hệ trung tâm.');
    return v;
  }
  /** Tự xếp luôn (true) hay chờ duyệt (false) của từng loại link. Sân thô theo cài đặt sân thô; loại khác theo cài đặt `dang_ky_link` (mặc định tự xếp luôn). */
  private async autoOf(cat: string): Promise<boolean> {
    if (cat === CAT) return (await this.sessions.practiceConfig()).sanThoLinkAuto;
    const c: any = await this.settings.get('dang_ky_link', null);
    return c?.[cat]?.auto === undefined ? true : c[cat].auto === true;
  }
  private async duration(): Promise<number> {
    const d = Number((await this.sessions.practiceConfig()).sanThoDuration);
    return SETTINGS.durations.includes(d) ? d : 120;
  }

  async info(token: string, catIn?: unknown) {
    const CAT = this.catOf(catIn), L = LINK_CATS[CAT].label;
    if (token === DEMO_TOKEN) return demoInfo(CAT);
    const u = await this.userOf(token), last = u.name.trim().replace(/\s+/g, ' ');   // họ tên đầy đủ (link riêng gửi đúng người)
    const today = nowVN().date, win = await this.windowOf(CAT, today, { exp: u.linkExp }), until = win.until, from = win.from;
    const zalo_oa = u.hoSoThu ? null : await zaloOaFollowUrl(this.prisma, this.settings, u.entityId);   // khung mời quan tâm OA (học viên chưa gắn Zalo)
    const closed = (message: string) => ({ name: last, state: 'closed' as const, message, note: '', today, until, duration: 0, pending: [] as any[], zalo_oa });
    const r = await this.booking.items(u.entityId);
    if (r.error) return closed(r.error);
    const it = (r.items as Record<string, any>)[CAT];
    if (!it) return closed(`Chương trình của bạn không có ${L}${CAT === 'san_tho' ? ', hoặc bạn được miễn sân thô' : ''}. Cần thay đổi xin liên hệ trung tâm.`);
    if (it.status !== 'open') return closed(String(it.note || `Hiện chưa đăng ký được ${L}.`).slice(0, 500));
    const mp = await this.maxPick(u, it), tuan = win.week ? { so_buoi: win.week.soBuoi, tu: from, den: until, mot_ngay: win.week.moiNgay1, ngay_moi: win.week.ngayMoi.map((n) => THU_LABEL[n]).join(', '), con: {} as Record<string, number> } : null;
    /* tuan_con: số buổi còn chọn được của từng tuần trong khoảng (khóa = Thứ 2 đầu tuần) để trang ẩn ô Sáng/Chiều/Tối của tuần đã đủ */
    const tuanCon: Record<string, number> = {};
    if (win.week) { const dt = await this.doiTuOf(u.entityId, CAT); for (const ws of weeksIn(from, until)) tuanCon[ws] = dt && weekStart(dt) === ws ? Math.max(1, win.week.soBuoi - (await this.weekUsed(u.entityId, CAT, ws))) : Math.max(0, win.week.soBuoi - (await this.weekUsed(u.entityId, CAT, ws))); let room = Object.values(tuanCon).reduce((a, b) => a + b, 0); if (!room && dt && weeksIn(from, until).includes(weekStart(dt))) room = 1; /* đổi buổi (L3) sang ngày khác CÙNG tuần với buổi cũ: vẫn chọn được 1 buổi */ if (room < mp.maxPick) { mp.maxPick = room; if (!room) mp.maxReason = 'tuan' as any; } }
    if (tuan) tuan.con = tuanCon;
    // Tuần đã đủ: tiến độ khóa ghi riêng (không để "còn đăng ký thêm được N buổi" như thể chọn được ngay)
    const note = win.week && mp.maxReason === ('tuan' as any) ? `Tiến độ khóa học: ${String(it.note ?? '').replace('còn đăng ký thêm được', 'còn lại (chọn ở các tuần sau)')}` : String(it.note ?? '');
    return { name: last, state: 'open' as const, message: '', note, today, from, until, tuan, duration: CAT === 'san_tho' ? await this.duration() : 0, pending: await this.pendingList(u, CAT), auto: await this.autoOf(CAT), zalo_oa, zalo_oa_ve: u.hoSoThu ? null : await zaloOaUrl(this.settings) /* hồ sơ thử: link có thể gắn trong mẫu ZBS gửi Zalo duyệt, Zalo từ chối trang tự chuyển */, ...mp };
  }

  /** Số buổi chọn thêm được một lượt = min(số buổi còn đăng ký được, chỗ trống trong tối đa MAX_BATCH đề nghị chờ duyệt cùng lúc). Link công khai nới giới hạn 3 của học viên đăng nhập; luồng đăng nhập giữ nguyên. */
  private async maxPick(u: AuthUser, it: any): Promise<{ maxPick: number; maxReason: 'full' | 'pending' | '' }> {
    const left = Number(String(it?.stats?.left ?? '').replace(',', '.')), unit = String(it?.stats?.unit ?? '');
    const byQuota = !Number.isFinite(left) ? MAX_BATCH : Math.max(0, unit === 'giờ' ? Math.ceil((left * 60) / 210 - 1e-6) : Math.floor(left + 1e-6));
    const pending = await this.prisma.request.count({ where: { studentId: u.entityId, requestType: 'booking', status: 'pending' } });
    const byPending = Math.max(0, MAX_BATCH - pending), n = Math.min(MAX_BATCH, byQuota, byPending);
    return { maxPick: n, maxReason: n > 0 ? '' : byQuota <= byPending ? 'full' : 'pending' };
  }

  /** Cấu hình chọn theo tuần của loại link (chỉ sân thô và DAT); null = không giới hạn theo tuần. */
  private async weekCfg(cat: string): Promise<WeekCfg | null> {
    const c = await this.sessions.practiceConfig(), w = cat === CAT ? c.tuanSanTho : cat === 'duong_truong' ? c.tuanDat : cat === 'sa_hinh' ? c.tuanSaHinh : null;
    return w && w.bat ? w : null;
  }
  /** Khoảng ngày được chọn trên link: theo tuần (nếu bật) hoặc như cũ (hôm nay → linkHorizonDays ngày tới). */
  async windowOf(cat: string, today = nowVN().date, o: { exp?: string; doi?: boolean } = {}): Promise<{ from: string; until: string; week: WeekCfg | null }> {
    const w = await this.weekCfg(cat);
    if (!w) return { from: today, until: addDays(today, SETTINGS.linkHorizonDays), week: null };
    // Link mời: khoảng gắn theo tin mời (suy từ ngày hết hạn của link), mở link trễ vẫn đúng khoảng đã báo
    const fromLink = o.exp ? windowFromExp(w, today, o.exp) : null;
    if (fromLink) return { ...fromLink, week: w };
    const x = bookingWindow(w, today);
    if (o.doi) return { from: today, until: x.until, week: w };   // đổi buổi: được chọn từ hôm nay tới hết khoảng (đổi sang ngày khác cùng tuần)
    return { from: x.from < today ? today : x.from, until: x.until, week: w };
  }
  /** Số buổi (đã xếp + đề nghị chờ duyệt) của học viên ở loại `cat` trong tuần bắt đầu `ws` (Thứ 2). */
  async weekUsed(studentId: number, cat: string, ws: string, excludeSessionId = 0): Promise<number> {
    const we = addDays(ws, 6);
    const n = await this.prisma.session.count({ where: { ...(excludeSessionId ? { id: { not: excludeSessionId } } : {}), type: 'Thực hành', category: cat, date: { gte: dateToDb(ws), lte: dateToDb(we) }, OR: [{ studentId }, { participants: { some: { studentId, kind: 'participant' } } }] } });
    const reqs = await this.prisma.request.findMany({ where: { studentId, requestType: 'booking', status: 'pending' }, select: { proposedData: true } });
    const p = reqs.filter((r) => { const d: any = r.proposedData ?? {}; return d.hang_muc === cat && d.kind !== 'cancel' && d.to?.ngay >= ws && d.to?.ngay <= we; }).length;
    return n + p;
  }
  /** Số buổi (đã xếp + chờ duyệt) của học viên ở loại `cat` trong một ngày. */
  async dayUsed(studentId: number, cat: string, date: string, excludeSessionId = 0): Promise<number> {
    const n = await this.prisma.session.count({ where: { ...(excludeSessionId ? { id: { not: excludeSessionId } } : {}), type: 'Thực hành', category: cat, date: dateToDb(date), OR: [{ studentId }, { participants: { some: { studentId, kind: 'participant' } } }] } });
    const reqs = await this.prisma.request.findMany({ where: { studentId, requestType: 'booking', status: 'pending' }, select: { proposedData: true } });
    return n + reqs.filter((r) => { const d: any = r.proposedData ?? {}; return d.hang_muc === cat && d.kind !== 'cancel' && d.to?.ngay === date; }).length;
  }
  /** Ngày buổi cũ đang đổi qua link (L3: đã hủy buổi cũ, chờ chọn buổi mới) của loại `cat`; rỗng nếu không. */
  private async doiTuOf(studentId: number, cat: string): Promise<string> {
    const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { data: true } }), d: any = st?.data ?? {};
    const loai = cat === 'duong_truong' ? 'dat' : cat, cho = d.doiCho?.[loai];
    return cho && String(cho.den) >= nowVN().date && cho.cu?.date ? String(cho.cu.date) : '';
  }
  /** Còn chọn được bao nhiêu buổi trong khoảng [from, until] theo giới hạn tuần (cộng các tuần). */
  async weekRoom(studentId: number, cat: string, w: WeekCfg, from: string, until: string): Promise<number> {
    let room = 0;
    for (const ws of weeksIn(from, until)) room += Math.max(0, w.soBuoi - (await this.weekUsed(studentId, cat, ws)));
    return room;
  }
  /** Chặn khi tuần của ngày đó đã đủ số buổi (BE kiểm tra lại, không tin giao diện). */
  private async assertWeek(studentId: number, cat: string, date: string, excludeSessionId = 0, o: { exp?: string; doiTu?: string } = {}) {
    const w = await this.weekCfg(cat); if (!w) return;
    const doiTu = o.doiTu || (await this.doiTuOf(studentId, cat));
    const win = await this.windowOf(cat, nowVN().date, { exp: o.exp, doi: !!doiTu || !!excludeSessionId });
    if (date < win.from || date > win.until) throw new BadRequestException(`Chỉ chọn được lịch từ ${dmy(win.from)} đến ${dmy(win.until)}.`);
    if (w.moiNgay1 && (await this.dayUsed(studentId, cat, date, excludeSessionId)) >= 1) throw new BadRequestException(`Ngày ${dmy(date)} bạn đã có 1 buổi ${LINK_CATS[cat].label} (mỗi ngày tối đa 1 buổi). Bạn chọn ngày khác nhé.`);
    const ws = weekStart(date);
    if (doiTu && weekStart(doiTu) === ws) return;   // đổi buổi sang ngày khác CÙNG tuần: không làm tăng số buổi trong tuần
    if ((await this.weekUsed(studentId, cat, ws, excludeSessionId)) >= w.soBuoi) throw new BadRequestException(`Tuần ${dmy(ws)}–${dmy(addDays(ws, 6))} bạn đã có đủ ${w.soBuoi} buổi ${LINK_CATS[cat].label} (mỗi tuần tối đa ${w.soBuoi} buổi).`);
  }

  private async pendingList(u: AuthUser, cat?: string) {
    return (await this.booking.mine(u)).filter((x: any) => (cat ? x.category === cat : !!LINK_CATS[x.category]) && x.status === 'pending').map((x: any) => ({ id: x.id, category: String(x.category), date: x.to?.ngay, start: x.to?.gio_bat_dau, end: x.to?.gio_ket_thuc }));
  }

  /** Lịch của chính học viên trong khoảng ngày (như trang lịch của học viên): buổi đã xếp + đề nghị sân thô đang chờ duyệt. */
  async calendar(token: string, from: string, to: string) {
    if (token === DEMO_TOKEN) return demoCalendar(from, to);
    const u = await this.userOf(token);
    if (!isDate(from) || !isDate(to) || to < from) throw new BadRequestException('Khoảng ngày không hợp lệ. Bạn tải lại trang nhé.');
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
    const pending = (await this.pendingList(u)).filter((p) => p.date && p.date >= from && p.date <= to).map((p) => ({ id: -p.id, date: p.date, start: p.start, end: p.end, type: 'Thực hành', category: p.category, theory: false, content: 'Đề nghị đang chờ duyệt', teacher_name: '', vehicle_name: '', class_name: '', location: '', pending: true }));
    return { from, to, events: [...events, ...pending] };
  }

  /** Mọi khung giờ sân thô còn trống của một ngày, theo đúng quy tắc của học viên đăng nhập (chưa gộp theo giờ). */
  private async rawSlots(u: AuthUser, date: string, CAT: string) {
    const win = await this.windowOf(CAT, nowVN().date, (u as any).linkExp ? { exp: (u as any).linkExp, doi: !!(await this.doiTuOf(u.entityId, CAT)) } : { doi: true });
    if (win.week && (date < win.from || date > win.until)) return { slots: [] as any[], message: `Chỉ chọn được lịch từ ${dmy(win.from)} đến ${dmy(win.until)}.`, rows: [] as any[] };
    const r: any = await this.booking.slots(u, { date, hang_muc: CAT, blocks: BLOCKS, until: win.until });
    return { slots: (r.slots ?? []) as any[], message: String(r.message ?? ''), rows: (r.rows ?? []) as any[] };
  }

  /** Các khung giờ của một ngày: mỗi khung liệt kê TẤT CẢ giáo viên còn rảnh (buổi nhóm có sẵn trước, rồi giáo viên ít buổi hơn). */
  private async slotItems(u: AuthUser, date: string, cat: string) {
    const r = await this.rawSlots(u, date, cat);
    const ids = [...new Set(r.slots.map((s) => Number(s.teacher)))], load = new Map<number, number>();
    if (ids.length) {
      const rows = await this.prisma.session.groupBy({ by: ['teacherId'], where: { teacherId: { in: ids }, type: 'Thực hành', date: { gte: dateToDb(addDays(date, -3)), lte: dateToDb(addDays(date, 3)) } }, _count: { _all: true } });
      for (const x of rows) if (x.teacherId) load.set(x.teacherId, x._count._all);
    }
    const byWindow = new Map<string, any[]>();
    for (const s of r.slots) { const k = `${s.start}-${s.end}`; (byWindow.get(k) ?? byWindow.set(k, []).get(k)!).push(s); }
    const items = [...byWindow.values()].sort((a, b) => a[0].start.localeCompare(b[0].start) || a[0].end.localeCompare(b[0].end)).map((c) => ({
      start: c[0].start, end: c[0].end, night: c.some((s) => !!s.night),
      options: orderByLoad(c, load).map((s) => ({ slot: `${s.teacher}|${s.vehicle}|${s.date}|${s.start}|${s.end}`, teacher: String(s.teacher_name ?? ''), group: !!s.group, ...(s.diem_den ? { diem_den: String(s.diem_den), lech_diem_den: !!s.lech_diem_den } : {}) })),
    }));
    return { items, message: r.message };
  }

  /** Giờ còn trống của một ngày; học viên tự chọn giáo viên. */
  async slots(token: string, catIn: unknown, date: string) {
    const CAT = this.catOf(catIn);
    if (token === DEMO_TOKEN) return demoSlots(CAT, date);
    const u = await this.userOf(token);
    if (!isDate(date)) throw new BadRequestException('Ngày không hợp lệ. Bạn tải lại trang rồi chọn lại nhé.');
    const r = await this.slotItems(u, date, CAT);
    // học viên tỉnh: khung có xe đưa đón cả 2 chiều thì gắn nhãn và đưa lên đầu (vẫn chọn được mọi khung)
    const kind = this.kindOfCat(CAT), flags = kind && r.items.length ? await this.route.coXeDuaDon(u.entityId, kind, r.items.map((x) => ({ date, start: x.start, end: x.end }))).catch(() => null) : null;
    const items = flags ? r.items.map((x, i) => ({ ...x, co_xe_dua_don: flags[i] })).sort((a, b) => Number(b.co_xe_dua_don) - Number(a.co_xe_dua_don)) : r.items;
    return { cat: CAT, date, duration: CAT === 'san_tho' ? await this.duration() : 0, message: r.items.length ? '' : (r.message || 'Ngày này không còn giờ trống.'), items };
  }

  /** Các ngày CÒN giờ trống từ `from` đến `to` (không có `to`: 14 ngày; tối đa 42 ngày, trong hạn đăng ký); chỉ trả ngày có giờ. `next` = ngày bắt đầu của lần "Xem thêm". */
  async days(token: string, catIn: unknown, from: string, to?: string) {
    const CAT = this.catOf(catIn);
    if (token === DEMO_TOKEN) return demoDays(CAT, from, to);
    const u = await this.userOf(token), today = nowVN().date, win = await this.windowOf(CAT, today, { exp: u.linkExp, doi: !!(await this.doiTuOf(u.entityId, CAT)) }), until = win.until;
    if (!(await freshGoc(60_000))) throw new BadRequestException(CAU_CHUA_DOI_CHIEU);   // không đối chiếu được lịch thầy/xe: nói rõ, không báo nhầm là hết giờ
    const start = isDate(from) && from >= win.from ? from : win.from;
    const dates: string[] = [];
    const cap = isDate(to ?? '') && to! >= start ? MAX_DAYS_RANGE : DAYS_PER_PAGE, last = isDate(to ?? '') && to! >= start ? (to! < until ? to! : until) : until;
    for (let d = start; d <= last && dates.length < cap; d = addDays(d, 1)) dates.push(d);
    const pend = await this.pendingList(u, CAT), out: { date: string; items: any[] }[] = [];
    for (let i = 0; i < dates.length; i += 4) {
      const part = await Promise.all(dates.slice(i, i + 4).map(async (date) => {
        const { items } = await this.slotItems(u, date, CAT);
        return { date, items: items.filter((w) => !pend.some((p) => p.date === date && p.start === w.start)) };
      }));
      for (const x of part) if (x.items.length) out.push(x);
    }
    // học viên tỉnh: gắn nhãn "Có xe đưa đón" cho khung có xe cả 2 chiều (vẫn chọn được mọi khung)
    const kind = this.kindOfCat(CAT), flat = out.flatMap((x) => x.items.map((w: any) => ({ date: x.date, start: w.start, end: w.end, w })));
    const flags = kind && flat.length ? await this.route.coXeDuaDon(u.entityId, kind, flat).catch(() => null) : null;
    if (flags) flat.forEach((x, i) => { x.w.co_xe_dua_don = flags[i]; });
    const nextDate = dates.length ? addDays(dates[dates.length - 1], 1) : null;
    return { cat: CAT, duration: CAT === 'san_tho' ? await this.duration() : 0, today, until, days: out, next: nextDate && nextDate <= until ? nextDate : null };
  }

  async book(token: string, catIn: unknown, slotIn: unknown) {
    const CAT = this.catOf(catIn), L = LINK_CATS[CAT].label;
    if (token === DEMO_TOKEN) return demoBook();
    const u = await this.userOf(token), slot = String(slotIn ?? '');
    if (!SLOT_RE.test(slot)) throw new BadRequestException('Khung giờ không hợp lệ. Bạn tải lại trang rồi chọn lại nhé.');
    const [, , date, start] = slot.split('|');
    // Chỉ nhận khung giờ nằm đúng trong danh sách vừa tính lại (không tin dữ liệu người dùng gửi lên).
    const raw = await this.rawSlots(u, date, CAT);
    if (!raw.slots.some((x) => `${x.teacher}|${x.vehicle}|${x.date}|${x.start}|${x.end}` === slot)) throw new BadRequestException('Khung giờ này không còn trống. Vui lòng chọn giờ khác.');
    if ((await this.pendingList(u, CAT)).some((x) => x.date === date && x.start === start)) throw new BadRequestException('Bạn đã gửi đề nghị cho khung giờ này, đang chờ duyệt.');
    await this.assertWeek(u.entityId, CAT, date, 0, { exp: (u as any).linkExp });
    try { await this.booking.createBooking(u, { hangMuc: CAT, slot, reason: `Đăng ký ${L} qua liên kết riêng` }, { maxPending: MAX_BATCH }); }
    catch (e: any) { if (e instanceof ForbiddenException) throw new BadRequestException(e.message); throw e; }
    await this.audit.log(u, 'create', 'dang-ky-lich', u.entityId, `Đăng ký ${L} qua liên kết: ${dmy(date)} ${start}`).catch(() => undefined);
    return { message: `Đã gửi đề nghị ${L} ${dmy(date)} lúc ${start}. Trung tâm sẽ duyệt và báo kết quả cho bạn.`, ruoc_canh_bao: await this.ruocCanhBao(u.entityId, CAT, date, start, slot.split('|')[4] ?? null) };
  }

  /**
   * Đăng ký theo BUỔI (sáng/chiều/tối) của nhiều ngày một lượt: mỗi mục dạng "YYYY-MM-DD|sang|chieu|toi".
   * Với từng buổi hệ thống thử LẦN LƯỢT các phương án (buổi ghép nhóm trước, rồi khung sớm nhất; mỗi khung thử các thầy/xe còn rảnh) cho tới khi xếp được,
   * nên một phương án bị người khác chiếm không làm hỏng cả buổi. Công tắc "tự xếp luôn" bật: xếp được là buổi chính thức ngay; tắt: thành đề nghị chờ duyệt.
   * Mục nào hết chỗ thì báo riêng để học viên chọn lại, các mục khác vẫn được ghi nhận.
   */
  async bookParts(token: string, catIn: unknown, partsIn: unknown) {
    const CAT = this.catOf(catIn);
    if (token === DEMO_TOKEN) return demoBookParts(partsIn);
    const list = Array.isArray(partsIn) ? [...new Set(partsIn.map((x) => String(x ?? '')))] : [];
    if (!list.length) throw new BadRequestException('Bạn chưa chọn buổi nào.');
    if (list.length > MAX_BATCH) throw new BadRequestException(`Mỗi lần chỉ gửi tối đa ${MAX_BATCH} buổi.`);
    const u = await this.userOf(token), auto = await this.autoOf(CAT), results: Record<string, any>[] = [];
    // Kiểm tra điều kiện của học viên TRƯỚC khi tìm chỗ: chưa xong lý thuyết / không học sân thô / đã đủ buổi thì báo đúng lý do cho từng buổi, không báo nhầm là "hết chỗ".
    const why = await this.ineligibleReason(u.entityId, CAT);
    if (why) return { auto, results: list.sort().map((key) => ({ key, ok: false, message: why })), ok: 0, fail: list.length };
    for (const key of list.sort()) {
      const [date, part] = key.split('|');
      try {
        if (!isDate(date ?? '') || !PARTS[part ?? '']) throw new BadRequestException('Buổi đăng ký không hợp lệ. Bạn tải lại trang rồi chọn lại nhé.');
        results.push(await this.placePart(u, key, date, part, auto, CAT));
      } catch (e: any) {
        if (e instanceof NotFoundException || (e instanceof HttpException && e.getStatus() === HttpStatus.TOO_MANY_REQUESTS)) throw e;
        results.push({ key, ok: false, message: e instanceof HttpException ? e.message : 'Chưa xếp được buổi này.' });
      }
    }
    for (const r of results) if (r.ok) r.ruoc_canh_bao = await this.ruocCanhBao(u.entityId, CAT, String(r.key).split('|')[0], r.start ?? null, r.end ?? null);
    const rcb = results.filter((r) => r.ok).map((r) => r.ruoc_canh_bao);
    if (results.some((r) => r.ok)) emitRegistration({ token: String(token), studentId: u.entityId, ...(CAT !== 'san_tho' ? { cat: CAT } : {}), results: results as any });   // sân thô giữ nguyên nội dung cũ (không có trường loai)   // báo n8n (chạy nền, không chờ)
    return { auto, results, ok: results.filter((r) => r.ok).length, fail: results.filter((r) => !r.ok).length, ruoc_canh_bao: rcb.find((x) => x?.can_ruoc && !x.co_chuyen) ?? rcb[0] ?? null };
  }

  /** Không còn khối nào để thử: nói đúng lý do (sát giờ / học viên đã có lịch / hết chỗ) thay vì chung chung. */
  private async explainEmpty(u: AuthUser, date: string, part: string, CAT: string) {
    const b = SAN_THO_BLOCKS.find((x) => x.key === part), raw = await this.rawSlots(u, date, CAT), row = raw.rows.find((x: any) => x.start === b?.start);
    const name = `Buổi ${PART_LABEL[part]} ngày ${dmy(date)}`;
    if (raw.message === CAU_CHUA_DOI_CHIEU) throw new BadRequestException(CAU_CHUA_DOI_CHIEU);
    if (/chưa có giáo viên hoặc xe/i.test(raw.message)) throw new BadRequestException(`Hiện chưa có giáo viên hoặc xe phù hợp với hạng của bạn để xếp ${LINK_CATS[CAT].label}. Vui lòng liên hệ trung tâm.`);
    if (/ngày tới/.test(raw.message) && !row) throw new BadRequestException(`${name} nằm ngoài thời gian đăng ký (chỉ đăng ký được trong ${SETTINGS.linkHorizonDays} ngày tới).`);
    if (!row) throw new BadRequestException(`${name} đã qua hoặc quá sát giờ (cần đăng ký trước ít nhất 2 giờ, và trong ${SETTINGS.linkHorizonDays} ngày tới).`);
    const cells = Object.values(row.cells ?? {}) as any[];
    if (cells.length && cells.every((c) => c.reason === 'Bạn đã có lịch')) throw new BadRequestException(`Bạn đã có lịch học trùng với ${name.toLowerCase()} (đã đăng ký hoặc có buổi khác). Hãy chọn buổi khác.`);
  }

  /** Lý do học viên chưa đăng ký được sân thô (null = đủ điều kiện). Dùng đúng các thông báo của luồng đặt giờ. */
  private async ineligibleReason(studentId: number, CAT: string, opts: { excludeSessionId?: number; allowCat?: string } = {}): Promise<string | null> {
    const st = await this.booking.items(studentId, opts);
    if (st.error) return String(st.error);
    const it = (st.items as Record<string, any>)[CAT];
    if (!it) return `Chương trình học của bạn không có ${LINK_CATS[CAT].label}. Cần thay đổi xin liên hệ trung tâm.`;
    if (it.status === 'open') return null;
    return it.status === 'full' ? `Bạn đã xếp đủ buổi ${LINK_CATS[CAT].label}, không cần đăng ký thêm.` : it.status === 'done' ? `Bạn đã học đủ ${LINK_CATS[CAT].label}.` : String(it.ly_do || it.note || `Hiện chưa đăng ký được ${LINK_CATS[CAT].label}.`);
  }

  /** Xếp một buổi (ngày + sáng/chiều/tối): thử từng phương án còn trống tới khi được; thử lại một vòng với danh sách mới nếu vừa bị người khác chiếm. */
  private async placePart(u: AuthUser, key: string, date: string, part: string, auto: boolean, CAT: string, xo: { excludeSessionId?: number; allowCat?: string; zalo?: boolean; doiTu?: string } = {}) {
    await this.assertWeek(u.entityId, CAT, date, xo.excludeSessionId ?? 0, { exp: (u as any).linkExp, doiTu: xo.doiTu });
    const L = LINK_CATS[CAT].label, pending = await this.pendingList(u, CAT);
    let lastMsg = 'Buổi này đã hết giờ trống.';
    for (let round = 0; round < 3; round++) {
      const { items } = await this.slotItems(u, date, CAT), inPart = items.filter((w) => PARTS[part](w.start) && !pending.some((x) => x.date === date && x.start === w.start));
      const ordered = [...inPart].sort((x, y) => Number(!!y.options[0]?.group) - Number(!!x.options[0]?.group) || x.start.localeCompare(y.start));
      const cands = ordered.flatMap((w) => w.options.map((o) => ({ w, o }))).slice(0, MAX_TRIES);
      if (!cands.length) { if (round === 0) await this.explainEmpty(u, date, part, CAT); break; }
      let lost = false;
      for (const { w, o } of cands) {
        try {
          const r = await this.booking.createBooking(u, { hangMuc: CAT, slot: o.slot, reason: xo.zalo ? `Đổi/đặt ${L} qua tin nhắn Zalo` : `Đăng ký ${L} qua liên kết riêng` }, { maxPending: MAX_BATCH, auto, excludeSessionId: xo.excludeSessionId, allowCat: xo.allowCat, zalo: xo.zalo });
          let members = 0, newId = 0;
          if (auto) {
            const ap = await this.booking.autoApprove(r.id); newId = ap.sessionId ?? 0;
            if (!ap.ok) { lastMsg = (ap.errors ?? []).join(' ') || lastMsg; lost = true; continue; }
            const x = ap.sessionId ? await this.prisma.session.findUnique({ where: { id: ap.sessionId }, include: { participants: true } }) : null;
            members = x ? new Set<number>([...(x.studentId ? [x.studentId] : []), ...x.participants.filter((q) => q.kind === 'participant').map((q) => q.studentId)]).size : 0;
          }
          const [teacherId, vehicleId] = o.slot.split('|').map(Number), v = await this.prisma.vehicle.findUnique({ where: { id: vehicleId } });
          await this.audit.log(u, 'create', 'dang-ky-lich', u.entityId, `Đăng ký ${L} qua liên kết (${auto ? 'tự xếp' : 'chờ duyệt'}): ${dmy(date)} ${w.start}`).catch(() => undefined);
          const label = `${w.start}–${w.end} · ${o.teacher}${v ? ` · Xe ${v.plateNumber}` : ''}`;
          return { key, ok: true, sessionId: newId, official: auto, start: w.start, end: w.end, teacher: o.teacher, vehicle: v?.plateNumber ?? '', teacherId, members, message: auto ? `Đã xếp: ${label}${members > 1 ? ` · học cùng ${members - 1} bạn` : ''}` : `Đã gửi, chờ duyệt: ${w.start}–${w.end}` };
        } catch (e: any) {
          if (!(e instanceof BadRequestException || e instanceof ForbiddenException)) throw e;
          const m = String(e.message);
          if (!m.startsWith('Khung giờ không còn phù hợp')) throw new BadRequestException(m);   // hết hạn mức, đang chờ duyệt quá nhiều...: thử phương án khác cũng vô ích
          lastMsg = m; lost = true;
        }
      }
      if (!lost) break;
    }
    throw new BadRequestException(`Buổi ${PART_LABEL[part]} ngày ${dmy(date)} đã hết chỗ. Bạn chọn buổi hoặc ngày khác nhé.`);
  }

  /* ---------- Đổi / đặt buổi ngay trong tin nhắn Zalo (n8n API A, API B): dùng đúng luật của trang chọn lịch ---------- */
  /** Người dùng "học viên" của một hồ sơ (như khi mở link riêng). */
  private async studentUser(studentId: number): Promise<AuthUser & { classId: number | null }> {
    const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { id: true, fullName: true, status: true, classId: true } });
    if (!st || INACTIVE_STATUSES.includes(st.status)) throw new NotFoundException('Không tìm thấy học viên.');
    return { accountId: 0, role: 'hoc_vien', entityId: st.id, name: st.fullName, username: 'n8n-zalo', superAdmin: false, modulePermissions: null, classId: st.classId };
  }
  /** Lý do không được chọn (rỗng = được): điều kiện học viên + khoảng ngày được chọn. */
  /** Lý do ngày này không đặt thêm được buổi (giới hạn tuần, mỗi ngày 1 buổi, ngoài khoảng được chọn); '' = được. */
  async weekBlock(studentId: number, cat: string, date: string): Promise<string> {
    try { await this.assertWeek(studentId, this.catOf(cat), date); return ''; } catch (e: any) { if (e instanceof BadRequestException) return String(e.message); throw e; }
  }
  /**
   * Ghép rước DAT: đặt học viên vào ĐÚNG một buổi DAT ghép có sẵn (theo luật của trang chọn lịch: điều kiện mở DAT, khoảng được chọn,
   * giới hạn tuần, mỗi ngày 1 buổi, cùng hạng, còn chỗ). Lỗi thì ném BadRequestException với câu gửi được cho học viên.
   */
  async joinDatSession(studentId: number, sessionId: number): Promise<void> {
    const s = await this.prisma.session.findUnique({ where: { id: sessionId } });
    if (!s || s.category !== 'duong_truong' || !s.teacherId || !s.vehicleId) throw new BadRequestException('Buổi DAT này không còn. Bạn chọn buổi khác nhé.');
    const why = await this.ineligibleReason(studentId, 'duong_truong');
    if (why) throw new BadRequestException(why);
    const date = dbToDate(s.date);
    await this.assertWeek(studentId, 'duong_truong', date);
    const u = await this.studentUser(studentId);
    const r = await this.booking.createBooking(u, { hangMuc: 'duong_truong', slot: `${s.teacherId}|${s.vehicleId}|${date}|${s.startTime}|${s.endTime}`, reason: 'Ghép rước DAT qua Zalo' }, { maxPending: MAX_BATCH, auto: true, zalo: true });
    const ap = await this.booking.autoApprove(r.id);
    if (!ap.ok) throw new BadRequestException((ap.errors ?? []).join(' ') || 'Buổi này đã hết chỗ. Bạn chọn buổi khác nhé.');
    if (ap.sessionId !== sessionId) {   // không ghép được vào đúng buổi (vừa bị chiếm / khác hạng): bỏ buổi mới tạo, báo hết chỗ
      if (ap.sessionId) await this.sessions.remove({ accountId: 0, role: 'admin', entityId: 0, name: 'Hệ thống (ghép rước DAT)', username: 'ghep-ruoc-dat', superAdmin: true, modulePermissions: null }, ap.sessionId, { quiet: true, khongBao: true }).catch(() => undefined);
      throw new BadRequestException('Buổi này đã hết chỗ. Bạn chọn buổi khác nhé.');
    }
    await this.audit.log(u, 'create', 'dang-ky-lich', studentId, `Ghép rước DAT: vào buổi ${dmy(date)} ${s.startTime}–${s.endTime}`).catch(() => undefined);
  }
  /** Buổi DAT có sẵn này học viên vào được thật không (đúng bước kiểm tra lúc đặt). */
  async vaoDuocBuoiDat(studentId: number, s: { teacherId: number | null; vehicleId: number | null; date: Date; startTime: string; endTime: string }): Promise<boolean> {
    return !!s.teacherId && !!s.vehicleId && (await freshGoc(60_000)) && this.booking.datDuoc(studentId, { teacher: s.teacherId, vehicle: s.vehicleId, date: dbToDate(s.date), start: s.startTime, end: s.endTime }, 'duong_truong');
  }
  async n8nIneligible(studentId: number, cat: string, opts: { excludeSessionId?: number; allowCat?: string } = {}): Promise<string> {
    return (await this.ineligibleReason(studentId, this.catOf(cat), opts)) ?? '';
  }
  /**
   * Các KHỐI giờ còn trống (Sáng / Chiều / Tối) của học viên từ `from` tới `to`, theo đúng luật trang chọn lịch:
   * trong khoảng được chọn (10 ngày, hoặc khoảng theo tuần), sát giờ ẩn, không trùng lịch của học viên, còn thầy/xe, giới hạn mỗi tuần.
   * Mỗi khối một dòng; BE tự chọn thầy/xe khi đặt (thầy đang ít buổi hơn, buổi nhóm có sẵn trước). `giao_vien` là thầy được xếp nếu đặt ngay.
   */
  async n8nFreeBlocks(studentId: number, catIn: string, from: string, to: string, khung: string, excludeSessionId = 0, doiTu = '') {
    const CAT = this.catOf(catIn), u = await this.studentUser(studentId), win = await this.windowOf(CAT, nowVN().date, { doi: !!excludeSessionId }), out: any[] = [], tuanDu: string[] = [];
    const lo = from > win.from ? from : win.from, hi = to < win.until ? to : win.until, week = win.week;
    if (!(await freshGoc(60_000))) throw new BadRequestException(CAU_CHUA_DOI_CHIEU);
    const pend = await this.pendingList(u, CAT);
    for (let d = lo; d <= hi; d = addDays(d, 1)) {
      // Tuần đã đủ (trừ khi đổi sang ngày khác CÙNG tuần với buổi cũ); mỗi ngày tối đa 1 buổi
      if (week && !(doiTu && weekStart(doiTu) === weekStart(d)) && (await this.weekUsed(studentId, CAT, weekStart(d), excludeSessionId)) >= week.soBuoi) { if (!tuanDu.includes(weekStart(d))) tuanDu.push(weekStart(d)); continue; }
      if (week?.moiNgay1 && (await this.dayUsed(studentId, CAT, d, excludeSessionId)) >= 1) continue;
      const { items } = await this.slotItems(u, d, CAT);
      for (const b of SAN_THO_BLOCKS) {
        if (khung && b.key !== khung) continue;
        const w = items.find((x) => x.start === b.start && !pend.some((p) => p.date === d && p.start === x.start));
        if (!w || !w.options.length) continue;
        const [, vId] = w.options[0].slot.split('|').map(Number), v = vId ? await this.prisma.vehicle.findUnique({ where: { id: vId }, select: { plateNumber: true } }) : null;
        out.push({ ngay: d, khung: b.key, bat_dau: b.start, ket_thuc: b.end, giao_vien: w.options[0].teacher, xe: v?.plateNumber ?? '', phuong_an: w.options.length, ghep_nhom: !!w.options[0].group, ...(w.options[0].diem_den ? { diem_den: w.options[0].diem_den, lech_diem_den: !!w.options[0].lech_diem_den } : {}) });
      }
    }
    return { from: lo, until: hi, window: win, items: out, tuanDu };
  }
  /** Đặt vào một khối giờ (luôn xếp luôn, không chờ duyệt). Trả session mới; lỗi thì ném BadRequest với câu tiếng Việt. */
  async n8nPlace(studentId: number, catIn: string, date: string, part: string, opts: { excludeSessionId?: number; allowCat?: string; doiTu?: string } = {}) {
    const CAT = this.catOf(catIn), u = await this.studentUser(studentId);
    const why = await this.ineligibleReason(studentId, CAT, { excludeSessionId: opts.excludeSessionId, allowCat: opts.allowCat });
    if (why) throw new BadRequestException(why);
    const r = await this.placePart(u, `${date}|${part}`, date, part, true, CAT, { ...opts, zalo: true });
    return r;
  }

  /** Đăng ký nhiều khung giờ một lượt: xử lý lần lượt từng khung, buổi nào lỗi thì báo riêng, các buổi khác vẫn được ghi nhận. */
  async bookMany(token: string, cat: unknown, slotsIn: unknown) {
    this.catOf(cat);
    if (token === DEMO_TOKEN) return demoBookMany(slotsIn);
    const list = Array.isArray(slotsIn) ? [...new Set(slotsIn.map((x) => String(x ?? '')))] : [];
    if (!list.length) throw new BadRequestException('Bạn chưa chọn khung giờ nào.');
    if (list.length > MAX_BATCH) throw new BadRequestException(`Mỗi lần chỉ gửi tối đa ${MAX_BATCH} buổi.`);
    const results: { slot: string; ok: boolean; message: string; ruoc_canh_bao?: any }[] = [];
    for (const slot of list) {
      try { const b = await this.book(token, cat, slot); results.push({ slot, ok: true, message: b.message, ...('ruoc_canh_bao' in b ? { ruoc_canh_bao: (b as any).ruoc_canh_bao } : {}) }); }
      catch (e: any) {
        if (e instanceof NotFoundException || (e instanceof HttpException && e.getStatus() === HttpStatus.TOO_MANY_REQUESTS)) throw e;
        results.push({ slot, ok: false, message: e instanceof HttpException ? e.message : 'Chưa gửi được đề nghị này.' });
      }
    }
    const rcb = results.filter((r) => r.ok).map((r) => r.ruoc_canh_bao);
    return { results, ok: results.filter((r) => r.ok).length, fail: results.filter((r) => !r.ok).length, ruoc_canh_bao: rcb.find((x) => x?.can_ruoc && !x.co_chuyen) ?? rcb[0] ?? null };
  }

  /** Cho nhân viên: link của một học viên. */
  /** Cho n8n (API 4): link + tình trạng đăng ký sân thô của học viên, cùng điều kiện với trang công khai. */
  async linkForN8n(studentId: number, catIn: unknown = CAT, days?: number): Promise<LinkN8n> {
    const CAT = this.catOf(catIn), L = LINK_CATS[CAT].label, win = await this.windowOf(CAT);
    // Chọn theo tuần: link còn hạn tới hết ngày cuối của khoảng được chọn (link mời Thứ 6 dùng được cả tuần sau)
    const linkDays = win.week ? daysBetween(nowVN().date, win.until) : days;   // hết hạn đúng ngày cuối khoảng (Chủ nhật) để mở trễ vẫn hiện đúng khoảng trong tin
    const { token, exp } = makeSanThoToken(studentId, jwtSecret(), Date.now(), linkDays || undefined);
    const origin = publicOrigin();
    if (!origin) throw new BadRequestException('Chưa cấu hình địa chỉ website (WEB_ORIGIN) nên chưa tạo được liên kết.');
    const r = await this.booking.items(studentId);
    const base = { url: `${origin}/admin/${LINK_CATS[CAT].page}?t=${token}`, t: token, han: expDate(exp) };
    if (r.error) return { ...base, state: 'closed' as const, message: r.error, da_hoc: 0, da_xep: 0, can: 0 };
    const it = (r.items as Record<string, any>)[CAT];
    if (!it) return { ...base, state: 'closed' as const, message: `Chương trình của bạn không có ${L}${CAT === 'san_tho' ? ', hoặc bạn được miễn sân thô' : ''}.`, da_hoc: 0, da_xep: 0, can: 0 };
    /* Sân thô: `can` là số buổi bắt buộc (4); `toi_da` là số buổi học thêm được tới (6) */
    const s = it.stats ?? {}, st = CAT === 'san_tho' && s.need !== undefined ? { toi_thieu: num(s.min) || num(s.need), toi_da: num(s.need) } : null;
    return { ...base, state: it.status === 'open' ? ('open' as const) : ('closed' as const), message: it.status === 'open' ? '' : String(it.ly_do || it.note || `Hiện chưa đăng ký được ${L}.`).slice(0, 500), tien_do: String(it.tien_do ?? (it.status === 'open' ? it.note ?? '' : '')).slice(0, 500), da_hoc: num(s.done), da_xep: num(s.queued), can: st ? st.toi_thieu : num(s.need), ...(st ?? {}), ...(it.da_chuyen_dat ? { da_chuyen_dat: true } : {}), ...(it.ngay_mo ? { ngay_mo: String(it.ngay_mo) } : {}) };
  }

  /**
   * Hai lựa chọn sau khi đủ 4 buổi sân thô: học thêm sân thô (tới 6 buổi) hoặc đăng ký DAT. Dùng chung cho việc `moi_san_tho_hoac_dat` (n8n) và trang "Chọn tiếp".
   * Lựa chọn nào chưa dùng được thì `mo` = false kèm `ly_do` viết cho học viên. null = không có hồ sơ.
   */
  async haiLuaChon(studentId: number, o: { exp?: string } = {}) {
    const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { data: true, class: { select: { data: true } } } });
    if (!st) return null;
    const r = await this.booking.items(studentId), bk = (r.items ?? {}) as Record<string, any>, today = nowVN().date;
    const pr = await this.booking.tienDo(studentId), row = pr?.items.find((x) => x.row.loai === 'san_tho'), mien = mienSanTho(st.data), chuyen = await daChuyenDat(this.prisma, studentId, st.data);
    const conCho = async (cat: string) => { const w = await this.windowOf(cat, today, { exp: o.exp }); return !w.week || (await this.weekRoom(studentId, cat, w.week, w.from, w.until)) > 0; };
    const xet = async (cat: string, ten: string) => {
      const it = bk[cat];
      if (r.error) return { mo: false, ly_do: r.error };
      if (!it) return { mo: false, ly_do: cat === 'san_tho' && mien ? 'Anh/chị được miễn sân thô.' : `Khóa học của anh/chị không có ${ten}.` };
      if (it.status === 'done') return { mo: false, ly_do: cat === 'san_tho' ? `Anh/chị đã học đủ ${row ? sanThoToiDa(row.row) : ''} buổi sân thô.`.replace('  ', ' ') : `Anh/chị đã học đủ ${ten}.` };
      if (it.status === 'full') return { mo: false, ly_do: `Anh/chị đã chọn đủ buổi ${ten}.` };
      if (it.status !== 'open') return { mo: false, ly_do: String(it.ly_do || it.note || `Chưa mở đăng ký ${ten}.`) };
      if (!(await conCho(cat))) return { mo: false, ly_do: `Anh/chị đã có buổi ${ten} trong tuần đang mở đăng ký.` };
      return { mo: true, ly_do: '' };
    };
    const sanTho = await xet('san_tho', 'sân thô'), dat = await xet('duong_truong', 'DAT'), datTu = khoaOf(st.class?.data).datTu;
    const onl = pr?.items.find((x) => x.row.loai === 'ly_thuyet_online');
    if (dat.mo && datTu && today < datTu) { dat.mo = false; dat.ly_do = `Khóa của anh/chị bắt đầu chạy DAT từ ngày ${dmy(datTu)}.`; }
    else if (!dat.mo && onl && !onl.ok && /^Cần hoàn thành học lý thuyết online/.test(dat.ly_do)) dat.ly_do = CAU_CHO_120_GIO;   // chỉ còn chờ nhân viên xác nhận 120 giờ
    return { daHoc: row ? Math.round(row.value * 100) / 100 : 0, du: !!row && duSanTho(row), toiThieu: row ? sanThoToiThieu(row.row) : 0, toiDa: row ? sanThoToiDa(row.row) : 0, mien, chuyen, sanTho, dat, items: pr?.items ?? [] };
  }

  /** Trang "Chọn tiếp" (mở từ nút duy nhất trong tin ZBS): hai nút sân thô / DAT, nút không dùng được thì ẩn và nêu lý do. */
  async chonTiep(token: string) {
    if (token === DEMO_TOKEN) return demoChonTiep();
    const u = await this.userOf(token), x = (await this.haiLuaChon(u.entityId, { exp: u.linkExp }))!;
    return { name: u.name.trim().replace(/\s+/g, ' '), mau: false, da_hoc: x.daHoc, toi_thieu: x.toiThieu, toi_da: x.toiDa, da_chuyen_dat: x.chuyen,
      san_tho: { ...x.sanTho, nhan: `Chọn lịch sân thô buổi ${Math.floor(x.daHoc + 1e-6) + 1}`, duong_dan: x.sanTho.mo ? `/admin/${LINK_CATS.san_tho.page}?t=${encodeURIComponent(token)}` : '' },
      dat: { ...x.dat, nhan: x.chuyen ? 'Chọn lịch DAT' : 'Đăng ký học DAT', duong_dan: x.dat.mo ? `/admin/${LINK_CATS.duong_truong.page}?t=${encodeURIComponent(token)}` : '' },
      zalo_oa: u.hoSoThu ? null : await zaloOaFollowUrl(this.prisma, this.settings, u.entityId) };
  }
  /** Link trang "Chọn tiếp" dùng cùng mã với link đăng ký đã tạo. */
  linkChonTiep(t: string) { const origin = publicOrigin(); return origin && t ? `${origin}/admin/${CHON_TIEP_PAGE}?t=${t}` : ''; }

  async linkFor(studentId: number, catIn?: unknown) {
    const cat = catIn === 'ghep_ruoc' ? 'ghep_ruoc' : this.catOf(catIn), meta = cat === 'ghep_ruoc' ? { label: 'ghép rước xe', page: 'dang-ky-ghep-ruoc' } : LINK_CATS[cat], L = meta.label;
    const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { fullName: true } });
    if (!st) throw new NotFoundException('Không tìm thấy học viên.');
    const { url, exp } = sanThoLinkUrl(studentId, jwtSecret(), undefined, meta.page);
    if (!url) throw new BadRequestException('Chưa cấu hình địa chỉ website (WEB_ORIGIN) nên chưa tạo được liên kết.');
    return { url, expires: expDate(exp), text: `Chào ${st.fullName}, bạn bấm vào liên kết này để ${cat === 'ghep_ruoc' ? 'chọn buổi DAT đi cùng (trung tâm rước bạn)' : `đăng ký giờ học ${L}`} (không cần đăng nhập, hạn đến ${dmy(expDate(exp))}): ${url}` };
  }
}

@Controller('san-tho-public')
export class SanThoPublicController {
  constructor(private s: SanThoPublicService) {}
  @Public() @Get(':token') info(@Param('token') t: string, @Query('cat') c: string) { return this.s.info(t, c); }
  @Public() @Get(':token/chon-tiep') chonTiep(@Param('token') t: string) { return this.s.chonTiep(t); }
  @Public() @Get(':token/calendar') calendar(@Param('token') t: string, @Query('from') from: string, @Query('to') to: string) { return this.s.calendar(t, from, to); }
  @Public() @Get(':token/slots') slots(@Param('token') t: string, @Query('cat') c: string, @Query('date') d: string) { return this.s.slots(t, c, d); }
  @Public() @Get(':token/days') days(@Param('token') t: string, @Query('cat') c: string, @Query('from') f: string, @Query('to') to: string) { return this.s.days(t, c, f, to); }
  @Public() @Post(':token/book-parts') bookParts(@Param('token') t: string, @Body() b: any) { return this.s.withRequestId(b?.request_id, 'san-tho-book-parts', () => this.s.bookParts(t, b?.cat, b?.parts)); }
  @Public() @Post(':token/book-many') bookMany(@Param('token') t: string, @Body() b: any) { return this.s.withRequestId(b?.request_id, 'san-tho-book-many', () => this.s.bookMany(t, b?.cat, b?.slots)); }
  @Public() @Post(':token/book') book(@Param('token') t: string, @Body() b: any) { return this.s.withRequestId(b?.request_id, 'san-tho-book', () => this.s.book(t, b?.cat, b?.slot)); }
}

@Controller('san-tho-link')
export class SanThoLinkController {
  constructor(private s: SanThoPublicService) {}
  @OfficeOnly() @Get(':studentId') link(@Param('studentId', ParseIntPipe) id: number, @Query('cat') c: string) { return this.s.linkFor(id, c); }
}
