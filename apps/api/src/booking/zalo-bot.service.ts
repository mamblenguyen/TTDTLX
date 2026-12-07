import { BadRequestException, Body, Controller, ForbiddenException, Headers, Injectable, Logger, Post, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Public } from '../auth/decorators';
import { AuthUser } from '../auth/access';
import { SESSION_CATEGORIES } from '../common/constants';
import { SettingsService } from '../common/settings.service';
import { NotifyService } from '../common/notify.service';
import { ZaloContactService } from '../common/zalo-contact.service';
import { CS_URL, keysFromText, testUserAllowed, windowOk } from '../common/zalo-cs';
import { NotifySettings } from '../common/notify-delivery';
import { addDaysStr, BotButton, BotMsg, botKeyOk, btn, csBody, ctxKey, ctxOf, Ctx, dayLabel, dmShort, intentOf, pageOf, PAGE_SIZE, parsePayload, SeenSet, SLOT_RE, slotParts, uniqueWindows } from '../common/zalo-bot';
import { parseSchedule, ParsedSchedule } from '../common/zalo-nlu';
import { dateToDb, dbToDate, nowVN } from '../common/time';
import { BookingService, SETTINGS } from './booking.service';

const SCAN_CAP = 10;   // mỗi lần bấm chỉ dò tối đa chừng này ngày (mỗi ngày là một lần tính giờ trống)
const NEED_LINK = 'Chào bạn! Để đăng ký hoặc đổi giờ học, em cần biết bạn là học viên nào.\nBạn vui lòng nhắn SỐ ĐIỆN THOẠI đã đăng ký với trung tâm (hoặc mã hồ sơ dạng HV-1234).';
const catLabel = (cat: string) => SESSION_CATEGORIES[cat]?.[0] ?? 'Thực hành';

/** Bot đặt/đổi giờ học qua Zalo OA. Không giữ trạng thái hội thoại: mọi lựa chọn nằm trong payload nút bấm. Chỉ gửi tin tư vấn qua OA (không SMS, không email). */
@Injectable()
export class ZaloBotService {
  private log = new Logger('ZaloBot');
  private dup = new SeenSet(500);
  constructor(private prisma: PrismaService, private booking: BookingService, private contacts: ZaloContactService, private notify: NotifyService, private settings: SettingsService) {}

  /** Nhận một tin của học viên, trả về các tin cần gửi lại. `unknown`: tin gõ tay chưa hiểu được (n8n có thể đẩy sang bước phân tích). */
  async handle(b: any): Promise<{ messages: BotMsg[]; unknown: boolean; linked: boolean; duplicate?: boolean; ignored?: boolean }> {
    const userId = String(b?.userId ?? '').slice(0, 64), text = String(b?.text ?? '').slice(0, 1000), msgId = String(b?.msgId ?? '').slice(0, 100);
    if (!/^[0-9A-Za-z_-]{3,64}$/.test(userId)) throw new BadRequestException('Thiếu hoặc sai userId.');
    if (!testUserAllowed(userId)) return { messages: [], unknown: false, linked: false, ignored: true };   // chế độ thử
    if (this.dup.seen(msgId)) return { messages: [], unknown: false, linked: true, duplicate: true };
    const c = await this.prisma.zaloContact.findUnique({ where: { userId } });
    if (!c?.studentId) return { messages: [{ text: NEED_LINK }], unknown: false, linked: false };
    const st = await this.prisma.student.findUnique({ where: { id: c.studentId }, select: { id: true, fullName: true, classId: true } });
    if (!st) return { messages: [{ text: NEED_LINK }], unknown: false, linked: false };
    const u: AuthUser = { accountId: 0, role: 'hoc_vien', entityId: st.id, name: st.fullName, username: 'zalo-bot', superAdmin: false, modulePermissions: null };

    const p = parsePayload(text);
    let act: string, args: string[], unknown = false, free: ParsedSchedule | undefined;
    if (p) { act = p.act; args = p.args; }
    else {
      const it = intentOf(text), k = keysFromText(text);
      // Câu tự do ("tôi học sa hình vào ngày 18/12 lúc 9h"): chỉ khi học viên muốn đăng ký (hoặc chưa rõ ý) và không phải tin gửi số điện thoại/mã hồ sơ.
      const f = (it === 'reg' || it === 'unknown') && !k.phones.length && !k.codes.length ? parseSchedule(text, nowVN().date) : null;
      if (f?.found && (f.cat || f.date || f.dateIssue || it === 'reg')) { act = 'free'; args = []; free = f; }
      else { act = it === 'unknown' ? 'menu' : it; args = []; unknown = it === 'unknown'; }
    }
    let messages: BotMsg[];
    try { messages = await this.route(u, st, act, args, free); }
    catch (e: any) { this.log.warn(`Bot lỗi (${act}): ${e?.message ?? e}`); messages = [{ text: 'Xin lỗi, hệ thống đang bận. Bạn thử lại sau ít phút hoặc nhắn trung tâm để được hỗ trợ.', buttons: [btn('Về menu', 'menu')] }]; }
    // Tin gõ tay chưa hiểu (trừ khi chỉ là số điện thoại/mã hồ sơ để liên kết): ghi lại để học thêm cách hiểu.
    if (unknown) {
      const k = keysFromText(text);
      if (k.phones.length || k.codes.length) unknown = false;
      else await this.prisma.auditLog.create({ data: { accountId: 0, actorName: 'zalo-bot', actionName: 'unknown', moduleName: 'zalo-bot', entityId: st.id, entityTitle: text.slice(0, 255) } }).catch(() => undefined);
    }
    return { messages, unknown, linked: true };
  }

  private async route(u: AuthUser, st: { id: number; fullName: string; classId: number | null }, act: string, a: string[], free?: ParsedSchedule): Promise<BotMsg[]> {
    switch (act) {
      case 'free': return this.freeBook(u, free ?? { found: false });
      case 'fb': return this.freeBookFromButton(u, a[0] ?? '', a[1] ?? '-', a[2] ?? '-');
      case 'reg': return this.reg(u);
      case 'chg': return this.chg(u);
      case 'mine': return this.mine(st);
      case 'days': return this.days(u, a[0] ?? '', a[1] ?? '');
      case 'times': return this.times(u, a[0] ?? '', a[1] ?? '', Number(a[2] ?? 0));
      case 'cf': return this.confirm(u, a[0] ?? '', a[1] ?? '');
      case 'ok': return this.submit(u, a[0] ?? '', a[1] ?? '');
      default: return this.menu(st.fullName);
    }
  }

  private menu(name: string): BotMsg[] {
    return [{ text: `Chào ${name}! Anh/chị cần gì ạ?`, buttons: [btn('Đăng ký giờ học', 'reg'), btn('Đổi giờ học', 'chg'), btn('Lịch của tôi', 'mine')] }];
  }
  private back = (extra: BotButton[] = []): BotButton[] => [...extra, btn('Về menu', 'menu')];

  /* ---------- đăng ký ---------- */
  private async reg(u: AuthUser): Promise<BotMsg[]> {
    const r = await this.booking.items(u.entityId);
    if (r.error) return [{ text: r.error, buttons: this.back() }];
    const all = Object.entries(r.items) as [string, any][], open = all.filter(([, it]) => it.status === 'open');
    if (!open.length) return [{ text: ['Hiện chưa có môn nào đăng ký thêm được.', ...all.map(([, it]) => `• ${it.label}: ${it.status === 'full' ? 'đã xếp đủ' : it.status === 'done' ? 'đã học đủ' : 'chưa mở đặt giờ'}`), 'Cần hỗ trợ thì anh/chị nhắn trung tâm nhé.'].join('\n'), buttons: this.back() }];
    if (open.length === 1) return this.days(u, 'c' + open[0][0], '');
    return [{ text: 'Anh/chị muốn đăng ký môn nào?', buttons: open.slice(0, 5).map(([cat, it]) => btn(it.label, 'days', 'c' + cat)) }];
  }

  /** Buổi thực hành của chính học viên còn đổi được. */
  private async movable(u: AuthUser, id: number) {
    const s = await this.prisma.session.findUnique({ where: { id } });
    if (!s || s.studentId !== u.entityId || s.type !== 'Thực hành') return null;
    if (await this.prisma.attendance.count({ where: { sessionId: id } })) return null;
    return new Date(`${dbToDate(s.date)}T${s.startTime}:00+07:00`).getTime() > Date.now() + SETTINGS.leadMinutes * 60_000 ? s : null;
  }
  private async checkCtx(u: AuthUser, c: Ctx | null): Promise<string> {
    if (!c) return 'Lựa chọn không hợp lệ.';
    if (c.kind === 'move' && !(await this.movable(u, c.sessionId))) return 'Buổi này không còn đổi được (đã diễn ra, đã điểm danh hoặc sát giờ học).';
    return '';
  }
  private slotQuery = (c: Ctx, date: string) => (c.kind === 'move' ? { date, source: String(c.sessionId) } : { date, duration: String(SETTINGS.defaultDuration), hang_muc: c.cat });

  /* ---------- câu tự do: "tôi học sa hình vào ngày 18/12 lúc 9h" ---------- */
  /** Bấm nút chọn môn sau khi học viên đã ghi ngày/giờ: mang theo ngày/giờ trong payload. */
  private freeBookFromButton(u: AuthUser, key: string, date: string, time: string): Promise<BotMsg[]> {
    const c = ctxOf(key);
    if (!c || c.kind !== 'book') return Promise.resolve(this.menu(u.name));
    return this.freeBook(u, { found: true, cat: c.cat, ...(/^\d{4}-\d{2}-\d{2}$/.test(date) ? { date } : {}), ...(/^\d{2}:\d{2}$/.test(time) ? { time } : {}) });
  }

  /** Dùng môn/ngày/giờ đã đọc được; thiếu gì thì hỏi bằng nút, đủ thì hỏi xác nhận. Không bao giờ tạo đề nghị khi chưa có bấm "Xác nhận". Thời lượng mặc định theo hệ thống (60 phút). */
  private async freeBook(u: AuthUser, f: ParsedSchedule): Promise<BotMsg[]> {
    const r = await this.booking.items(u.entityId);
    if (r.error) return [{ text: r.error, buttons: this.back() }];
    const items = r.items as Record<string, any>, open = Object.entries(items).filter(([, it]) => it.status === 'open');
    let cat = f.cat;
    if (cat) {
      const it = items[cat];
      if (!it) return [{ text: `Chương trình của anh/chị không có môn ${catLabel(cat)}.`, buttons: this.back([btn('Đăng ký giờ học', 'reg')]) }];
      if (it.status !== 'open') return [{ text: `Hiện chưa đăng ký được ${it.label}: ${String(it.note ?? '').slice(0, 400)}`, buttons: this.back() }];
    } else if (open.length === 1) cat = open[0][0];
    else if (!open.length) return this.reg(u);
    else return [{ text: 'Anh/chị muốn đăng ký môn nào?', buttons: open.slice(0, 5).map(([k, it]) => btn(it.label, 'fb', 'c' + k, f.date ?? '-', f.time ?? '-')) }];
    const c: Ctx = { kind: 'book', cat }, key = ctxKey(c), today = nowVN().date, end = addDaysStr(today, SETTINGS.horizonDays);
    const ask = async (text: string) => { const m = await this.days(u, key, ''); return [{ text: [text, m[0]?.text ?? ''].filter(Boolean).join('\n'), buttons: m[0]?.buttons }] as BotMsg[]; };
    if (f.dateIssue === 'invalid') return ask('Em chưa hiểu ngày anh/chị ghi (ngày không hợp lệ).');
    if (f.dateIssue === 'past') return ask('Ngày đó đã qua rồi ạ.');
    if (f.date && (f.date < today || f.date > end)) return ask(`Chỉ đăng ký được trong ${SETTINGS.horizonDays} ngày tới (từ hôm nay đến ${dmShort(end)}).`);
    if (!f.date) return this.days(u, key, '');
    if (!f.time) return this.times(u, key, f.date, 0);
    const res: any = await this.booking.slots(u, this.slotQuery(c, f.date) as any), wins = uniqueWindows<any>(res.slots ?? []);
    if (!wins.length) return [{ text: res.message || `Ngày ${dmShort(f.date)} đã hết giờ trống. Anh/chị chọn ngày khác nhé.`, buttons: [btn('Chọn ngày khác', 'days', key), ...this.back()].slice(0, 5) }];
    const hit = wins.find((w) => w.start === f.time);
    if (hit) return this.confirm(u, key, `${hit.teacher}|${hit.vehicle}|${hit.date}|${hit.start}|${hit.end}`);
    const toMin = (x: string) => +x.slice(0, 2) * 60 + +x.slice(3, 5), want = toMin(f.time);
    const near = [...wins].sort((a, b) => Math.abs(toMin(a.start) - want) - Math.abs(toMin(b.start) - want)).slice(0, PAGE_SIZE).sort((a, b) => a.start.localeCompare(b.start));
    return [{ text: `${f.time} ngày ${dmShort(f.date)} không còn trống. Các giờ gần nhất còn trống:`, buttons: near.map((w) => btn(`${w.start}–${w.end}${w.night ? ' (tối)' : ''}`, 'cf', key, `${w.teacher}|${w.vehicle}|${w.date}|${w.start}|${w.end}`)) }];
  }

  /* ---------- chọn ngày ---------- */
  private async days(u: AuthUser, key: string, from: string): Promise<BotMsg[]> {
    const c = ctxOf(key), bad = await this.checkCtx(u, c);
    if (bad || !c) return [{ text: bad, buttons: this.back() }];
    const today = nowVN().date, end = addDaysStr(today, SETTINGS.horizonDays);
    let d = /^\d{4}-\d{2}-\d{2}$/.test(from) && from > today ? from : today;
    const found: string[] = []; let scanned = 0;
    while (d <= end && found.length < PAGE_SIZE && scanned < SCAN_CAP) {
      if ((await this.booking.slots(u, this.slotQuery(c, d) as any)).slots.length) found.push(d);
      d = addDaysStr(d, 1); scanned++;
    }
    const more = d <= end, buttons = found.map((x) => btn(dayLabel(x), 'times', ctxKey(c), x, 0));
    if (more) buttons.push(btn('Xem ngày sau', 'days', ctxKey(c), d));
    const title = c.kind === 'move' ? 'Anh/chị muốn đổi sang ngày nào?' : `Đăng ký ${catLabel(c.cat)}: anh/chị chọn ngày học (chỉ hiện ngày còn giờ trống)`;
    if (!found.length && !more) return [{ text: `Trong ${SETTINGS.horizonDays} ngày tới hiện chưa còn giờ trống phù hợp. Anh/chị nhắn trung tâm để được sắp xếp nhé.`, buttons: this.back() }];
    return [{ text: found.length ? title : 'Các ngày vừa xem đều đã kín giờ. Anh/chị bấm "Xem ngày sau" nhé.', buttons }];
  }

  /* ---------- chọn giờ ---------- */
  private async times(u: AuthUser, key: string, date: string, page: number): Promise<BotMsg[]> {
    const c = ctxOf(key), bad = await this.checkCtx(u, c);
    if (bad || !c) return [{ text: bad, buttons: this.back() }];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return [{ text: 'Ngày không hợp lệ.', buttons: this.back() }];
    const r: any = await this.booking.slots(u, this.slotQuery(c, date) as any), wins = uniqueWindows<any>(r.slots ?? []);
    if (!wins.length) return [{ text: r.message || 'Ngày này đã hết giờ trống, anh/chị chọn ngày khác nhé.', buttons: [btn('Chọn ngày khác', 'days', ctxKey(c)), ...this.back()].slice(0, 5) }];
    const { rows, more } = pageOf(wins, page), buttons = rows.map((s) => btn(`${s.start}–${s.end}${s.night ? ' (tối)' : ''}`, 'cf', ctxKey(c), `${s.teacher}|${s.vehicle}|${s.date}|${s.start}|${s.end}`));
    if (more) buttons.push(btn('Giờ khác', 'times', ctxKey(c), date, page + 1));
    return [{ text: `${dayLabel(date)}: anh/chị chọn giờ học`, buttons }];
  }

  /** Chỉ nhận khung giờ nằm đúng trong danh sách giờ trống hệ thống tính lại ngay lúc này (học viên có thể tự gõ payload giả). */
  private async offered(u: AuthUser, c: Ctx, slot: string): Promise<boolean> {
    const s = slotParts(slot), r: any = await this.booking.slots(u, this.slotQuery(c, s.date) as any);
    return (r.slots ?? []).some((x: any) => `${x.teacher}|${x.vehicle}|${x.date}|${x.start}|${x.end}` === slot);
  }
  private stale = (c: Ctx): BotMsg[] => [{ text: 'Khung giờ này không còn trống hoặc không hợp lệ. Anh/chị chọn lại giờ khác nhé.', buttons: [btn('Chọn giờ khác', 'days', ctxKey(c)), ...this.back()] }];

  /* ---------- xác nhận và gửi đề nghị ---------- */
  private async describe(key: string, slot: string) {
    const s = slotParts(slot), [t, v] = await Promise.all([this.prisma.staff.findUnique({ where: { id: s.teacher }, select: { fullName: true } }), this.prisma.vehicle.findUnique({ where: { id: s.vehicle }, select: { plateNumber: true } })]);
    return `${dayLabel(s.date)} ${s.start}–${s.end} · GV ${t?.fullName ?? ''} · Xe ${v?.plateNumber ?? ''}`;
  }
  private async confirm(u: AuthUser, key: string, slot: string): Promise<BotMsg[]> {
    const c = ctxOf(key), bad = await this.checkCtx(u, c);
    if (bad || !c) return [{ text: bad, buttons: this.back() }];
    if (!SLOT_RE.test(slot)) return [{ text: 'Khung giờ không hợp lệ.', buttons: this.back() }];
    if (!(await this.offered(u, c, slot))) return this.stale(c);
    const what = c.kind === 'move' ? 'đổi buổi học sang' : `đăng ký ${catLabel(c.cat)}`;
    return [{ text: `Xác nhận gửi đề nghị ${what}:\n${await this.describe(key, slot)}\n(Người phụ trách lịch sẽ duyệt rồi báo lại.)`, buttons: [btn('Xác nhận', 'ok', ctxKey(c), slot), btn('Chọn lại', 'days', ctxKey(c))] }];
  }
  private async submit(u: AuthUser, key: string, slot: string): Promise<BotMsg[]> {
    const c = ctxOf(key), bad = await this.checkCtx(u, c);
    if (bad || !c) return [{ text: bad, buttons: this.back() }];
    if (!SLOT_RE.test(slot)) return [{ text: 'Khung giờ không hợp lệ.', buttons: this.back() }];
    const s = slotParts(slot);
    // Bấm "Xác nhận" hai lần: không tạo đề nghị trùng.
    if (c.kind === 'book') {
      const pend = await this.prisma.request.findMany({ where: { studentId: u.entityId, requestType: 'booking', status: 'pending' }, select: { proposedData: true } });
      if (pend.some((r) => { const p: any = r.proposedData; return p?.hang_muc === c.cat && p?.to?.ngay === s.date && p?.to?.gio_bat_dau === s.start; })) return [{ text: 'Đề nghị này đã được gửi trước đó và đang chờ duyệt.', buttons: this.back() }];
    }
    if (!(await this.offered(u, c, slot))) return this.stale(c);
    try {
      if (c.kind === 'book') await this.booking.createBooking(u, { hangMuc: c.cat, slot, reason: 'Đặt giờ qua Zalo OA' });
      else await this.booking.createMove(u, { sourceSessionId: c.sessionId, slot, reason: 'Đổi giờ qua Zalo OA' });
    } catch (e: any) {
      if (e instanceof BadRequestException || e instanceof ForbiddenException) return [{ text: `Chưa gửi được đề nghị: ${e.message}`, buttons: [btn('Chọn giờ khác', 'days', ctxKey(c)), ...this.back()] }];
      throw e;
    }
    return [{ text: `Đã gửi đề nghị: ${await this.describe(key, slot)}\nKhi người phụ trách duyệt, trung tâm sẽ báo kết quả cho anh/chị.`, buttons: this.back() }];
  }

  /* ---------- xem lịch / chọn buổi cần đổi ---------- */
  private async mine(st: { id: number; classId: number | null }): Promise<BotMsg[]> {
    const today = nowVN().date;
    const rows = await this.prisma.session.findMany({
      where: { date: { gte: dateToDb(today) }, OR: [{ studentId: st.id }, { participants: { some: { studentId: st.id } } }, ...(st.classId ? [{ classId: st.classId, studentId: null }] : [])] },
      orderBy: [{ date: 'asc' }, { startTime: 'asc' }], take: 8, include: { teacher: { select: { fullName: true } } },
    });
    const pending = await this.prisma.request.count({ where: { studentId: st.id, requestType: { in: ['booking', 'reschedule'] }, status: 'pending' } });
    const lines = rows.map((r) => `• ${dmShort(dbToDate(r.date))} ${r.startTime}–${r.endTime} · ${r.type === 'Thực hành' ? catLabel(r.category ?? '') : r.type}${r.teacher?.fullName ? ' · GV ' + r.teacher.fullName : ''}`);
    return [{ text: [lines.length ? 'Lịch sắp tới của anh/chị:' : 'Anh/chị chưa có buổi học nào sắp tới.', ...lines, ...(pending ? [`(Đang có ${pending} đề nghị chờ duyệt.)`] : [])].join('\n'), buttons: this.back() }];
  }
  private async chg(u: AuthUser): Promise<BotMsg[]> {
    const today = nowVN().date;
    const rows = (await this.prisma.session.findMany({ where: { studentId: u.entityId, type: 'Thực hành', date: { gte: dateToDb(today) }, attendance: { none: {} } }, orderBy: [{ date: 'asc' }, { startTime: 'asc' }], take: 12 }))
      .filter((s) => new Date(`${dbToDate(s.date)}T${s.startTime}:00+07:00`).getTime() > Date.now() + SETTINGS.leadMinutes * 60_000);
    if (!rows.length) return [{ text: 'Anh/chị chưa có buổi thực hành nào còn đổi được.', buttons: this.back([btn('Đăng ký giờ học', 'reg')]) }];
    return [{ text: 'Anh/chị muốn đổi buổi nào?', buttons: rows.slice(0, 5).map((s) => btn(`${dmShort(dbToDate(s.date))} ${s.startTime} ${catLabel(s.category ?? '')}`, 'days', 'm' + s.id)) }];
  }

  /* ---------- gửi tin qua Zalo OA ---------- */
  /** Gửi các tin (có nút) tới người dùng qua tin tư vấn của OA. Chỉ gửi được khi còn trong khung sau lần nhắn gần nhất; không dùng SMS/email. */
  async send(b: any): Promise<{ ok: boolean; sent: number }> {
    const userId = String(b?.userId ?? '').slice(0, 64);
    if (!/^[0-9A-Za-z_-]{3,64}$/.test(userId)) throw new BadRequestException('Thiếu hoặc sai userId.');
    if (!testUserAllowed(userId)) return { ok: true, sent: 0 };   // chế độ thử: không gửi cho người ngoài danh sách
    const msgs: BotMsg[] = (Array.isArray(b?.messages) ? b.messages : []).filter((m: any) => m && typeof m.text === 'string' && m.text.trim()).slice(0, 3);
    if (!msgs.length) return { ok: true, sent: 0 };
    const c = await this.prisma.zaloContact.findUnique({ where: { userId } });
    if (!c || !c.following) throw new BadRequestException('Người dùng chưa nhắn OA hoặc đã bỏ quan tâm OA.');
    if (!windowOk(c.lastInteractAt, new Date(), await this.contacts.windowHours())) throw new BadRequestException('Đã quá khung thời gian được gửi tin tư vấn.');
    const s = ((await this.settings.get<NotifySettings>('dtlx_qldt_notify_settings')) ?? {}) as NotifySettings;
    if (!s.zalo_cs_enabled || !s.zalo_oa_token) throw new BadRequestException('Chưa bật tin tư vấn Zalo OA hoặc chưa có mã truy cập (Cài đặt › Gửi thông báo ra ngoài).');
    let sent = 0;
    for (const m of msgs) { await this.notify.sender.zaloCs?.({ url: CS_URL, body: csBody(userId, m) } as any); sent++; }
    return { ok: true, sent };
  }
}

@Controller('zalo-bot')
export class ZaloBotController {
  constructor(private s: ZaloBotService) {}
  private guard(key?: string) { if (!botKeyOk(process.env.ZALO_BOT_KEY, key)) throw new UnauthorizedException('Khóa bot không hợp lệ.'); }
  /** n8n gọi: nhận tin của học viên, trả các tin cần gửi lại. */
  @Public() @Post('handle') handle(@Headers('x-bot-key') key: string, @Body() b: any) { this.guard(key); return this.s.handle(b); }
  /** n8n gọi: gửi các tin (có nút) qua Zalo OA. */
  @Public() @Post('send') send(@Headers('x-bot-key') key: string, @Body() b: any) { this.guard(key); return this.s.send(b); }
}
