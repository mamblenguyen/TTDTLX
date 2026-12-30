import { BadRequestException, Body, Controller, Get, Headers, Injectable, Logger, NotFoundException, Param, ParseIntPipe, Post, Query, Req, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from './settings.service';
import { AuditService } from './audit.service';
import { CurrentUser, OfficeOnly, Public } from '../auth/decorators';
import { AuthUser } from '../auth/access';
import { CS_DEFAULT_HOURS, keysFromText, parseZaloEvent, signatureOk, windowOk } from './zalo-cs';
import { NotifySettings } from './notify-delivery';
import type { ZaloContact } from '@prisma/client';
import { KHONG_HANG_A, dauNgayVN } from './pham-vi-gui';
import { ngayHopLe } from './n8n-jobs';
import { TT_ZALO, ZaloOaView, ngayVN, zaloBaoQuanTam, zaloOaCua } from './zalo-quan-tam';

const vn = (d: Date | null) => (d ? new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 16).replace('T', ' ') : '');
const OPEN_STATUS = { notIn: ['Lưu trữ', 'Nghỉ'] };

/** Người dùng Zalo đã tương tác với OA: nhận sự kiện từ Zalo, tự gắn với hồ sơ học viên (theo số điện thoại hoặc mã hồ sơ trong tin nhắn), cho phép gắn tay. */
@Injectable()
export class ZaloContactService {
  private log = new Logger('ZaloContact');
  constructor(private prisma: PrismaService, private settings: SettingsService, private audit: AuditService) {}

  private async cfg(): Promise<NotifySettings> { return ((await this.settings.get<NotifySettings>('dtlx_qldt_notify_settings')) ?? {}) as NotifySettings; }
  async windowHours(): Promise<number> { const h = Number((await this.cfg()).zalo_cs_hours); return h > 0 && h <= 168 ? h : CS_DEFAULT_HOURS; }

  /** Học viên khớp với số điện thoại hoặc mã hồ sơ; chỉ nhận khi đúng MỘT hồ sơ còn hoạt động. */
  async matchStudent(text: string): Promise<number> {
    const { phones, codes } = keysFromText(text), found = new Set<number>();
    for (const c of codes) for (const s of await this.prisma.student.findMany({ where: { profileCode: c, status: OPEN_STATUS }, select: { id: true }, take: 3 })) found.add(s.id);
    if (!found.size) for (const p of phones) {
      const variants = [p, '+84' + p.slice(1), '84' + p.slice(1)];
      for (const s of await this.prisma.student.findMany({ where: { phone: { in: variants }, status: OPEN_STATUS }, select: { id: true }, take: 3 })) found.add(s.id);
    }
    return found.size === 1 ? [...found][0] : 0;
  }

  async handle(body: any, raw: string, signature: string | undefined) {
    const s = await this.cfg(), secret = String(s.zalo_oa_secret ?? '');
    if (secret && !signatureOk(String(body?.app_id ?? s.zalo_app_id ?? ''), raw, String(body?.timestamp ?? ''), secret, signature)) throw new UnauthorizedException('Chữ ký không hợp lệ.');
    const ev = parseZaloEvent(body);
    if (!ev) return { ok: true, ignored: true };
    const at = ev.at ?? new Date(), cur = await this.prisma.zaloContact.findUnique({ where: { userId: ev.userId } });
    if (ev.kind === 'unfollow') { if (cur && !(cur.followUpdatedAt && cur.followUpdatedAt > at)) await this.prisma.zaloContact.update({ where: { id: cur.id }, data: zaloBaoQuanTam(cur, false, at).data }); return { ok: true }; }
    const data = { lastInteractAt: cur?.lastInteractAt && cur.lastInteractAt > at ? cur.lastInteractAt : at, following: true, ...(ev.kind === 'follow' ? zaloBaoQuanTam(cur, true, at).data : {}), ...(ev.kind === 'text' ? { lastText: ev.text.slice(0, 500) } : {}) };
    const row = cur ? await this.prisma.zaloContact.update({ where: { id: cur.id }, data }) : await this.prisma.zaloContact.create({ data: { userId: ev.userId, ...data } });
    if (ev.kind === 'text' && !row.studentId) {
      const sid = await this.matchStudent(ev.text);
      if (sid) await this.attach(row.id, sid, 0);
    }
    return { ok: true };
  }

  /** Gắn một người dùng Zalo với học viên (mỗi học viên chỉ giữ một liên kết: liên kết cũ bị gỡ). */
  private async attach(contactId: number, studentId: number, by: number) {
    await this.prisma.zaloContact.updateMany({ where: { studentId, id: { not: contactId } }, data: { studentId: 0, linkedBy: 0 } });
    await this.prisma.zaloContact.update({ where: { id: contactId }, data: { studentId, linkedBy: by } });
  }

  async list(): Promise<any> {
    const hours = await this.windowHours(), now = new Date();
    const rows = await this.prisma.zaloContact.findMany({ orderBy: [{ lastInteractAt: 'desc' }, { id: 'desc' }], take: 200 });
    const ids = rows.map((r) => r.studentId).filter(Boolean), names = new Map((ids.length ? await this.prisma.student.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true, profileCode: true, phone: true } }) : []).map((x) => [x.id, x]));
    const view = (r: (typeof rows)[number]) => ({ id: r.id, userId: r.userId, studentId: r.studentId, student: names.get(r.studentId)?.fullName ?? '', code: names.get(r.studentId)?.profileCode ?? '', lastAt: vn(r.lastInteractAt), lastText: r.lastText ?? '', following: r.following, inWindow: windowOk(r.lastInteractAt, now, hours) });
    return { windowHours: hours, unlinked: rows.filter((r) => !r.studentId).slice(0, 50).map(view), linked: rows.filter((r) => r.studentId).slice(0, 100).map(view) };
  }

  /** Bảng kiểm cấu hình Zalo OA: biết ngay đã sẵn sàng gửi tin tư vấn tự động chưa và còn thiếu gì (không trả về giá trị bí mật). */
  async status() {
    const s = await this.cfg(), hours = await this.windowHours();
    const [total, linked, last, noPhone] = await Promise.all([
      this.prisma.zaloContact.count(), this.prisma.zaloContact.count({ where: { studentId: { gt: 0 } } }),
      this.prisma.zaloContact.findFirst({ orderBy: { lastInteractAt: 'desc' }, select: { lastInteractAt: true } }),
      this.prisma.student.count({ where: { status: { notIn: ['Lưu trữ', 'Nghỉ', 'Đã cấp GPLX', 'Đã thi đạt'] }, OR: [{ phone: null }, { phone: '' }] } }),
    ]);
    const token = !!String(s.zalo_oa_token ?? '').trim(), enabled = !!s.zalo_cs_enabled, secret = !!String(s.zalo_oa_secret ?? '').trim(), events = total > 0;
    return { token, enabled, secret, events, total, linked, unlinked: total - linked, lastEvent: vn(last?.lastInteractAt ?? null), noPhone, windowHours: hours, ready: token && enabled && events };
  }

  /** `ref`: mã hồ sơ (HV-…) hoặc số điện thoại của học viên. */
  async link(u: AuthUser, contactId: number, ref: string) {
    const c = await this.prisma.zaloContact.findUnique({ where: { id: contactId } });
    if (!c) throw new NotFoundException('Không tìm thấy người dùng Zalo.');
    const key = String(ref ?? '').trim();
    if (!key) throw new BadRequestException('Nhập mã hồ sơ hoặc số điện thoại học viên.');
    const byPhone = await this.matchStudent(key);
    if (!byPhone) throw new BadRequestException('Không tìm thấy đúng một học viên với mã hồ sơ hoặc số điện thoại này.');
    await this.attach(contactId, byPhone, u.entityId);
    await this.audit.log(u, 'update', 'bao-zalo', byPhone, 'Gắn Zalo OA với học viên');
    return { message: 'Đã gắn Zalo với học viên.' };
  }
  async unlink(u: AuthUser, contactId: number) {
    const c = await this.prisma.zaloContact.findUnique({ where: { id: contactId } });
    if (!c) throw new NotFoundException('Không tìm thấy người dùng Zalo.');
    await this.prisma.zaloContact.update({ where: { id: contactId }, data: { studentId: 0, linkedBy: 0 } });
    await this.audit.log(u, 'update', 'bao-zalo', c.studentId, 'Gỡ liên kết Zalo OA');
    return { message: 'Đã gỡ liên kết.' };
  }

  /** Trạng thái quan tâm OA của từng học viên. */
  async trangThai(ids: number[]): Promise<Map<number, ZaloOaView>> {
    const by = new Map<number, ZaloContact[]>();
    for (const c of ids.length ? await this.prisma.zaloContact.findMany({ where: { studentId: { in: ids } } }) : []) by.set(c.studentId, [...(by.get(c.studentId) ?? []), c]);
    return new Map(ids.map((id) => [id, zaloOaCua(by.get(id) ?? [])]));
  }
  /** Điều kiện lọc danh sách học viên theo trạng thái quan tâm OA. */
  async whereTheo(tt: string): Promise<any | null> {
    if (!(TT_ZALO as readonly string[]).includes(tt)) return null;
    const rows = await this.prisma.zaloContact.findMany({ where: { studentId: { gt: 0 } }, select: { studentId: true, following: true } });
    const co = new Set(rows.map((r) => r.studentId)), qt = new Set(rows.filter((r) => r.following).map((r) => r.studentId));
    return tt === 'chua' ? { id: { notIn: [...co] } } : { id: { in: tt === 'quan_tam' ? [...qt] : [...co].filter((x) => !qt.has(x)) } };
  }

  /**
   * Thống kê quan tâm OA của học viên NHẬP HỒ SƠ trong khoảng ngày (trống = mọi hồ sơ). Không tính hạng A, A1, hồ sơ lưu trữ và hồ sơ đánh dấu "hồ sơ thử".
   * Đã nhận tin = n8n báo gửi được ít nhất một tin qua OA hoặc ZBS (không tính tin chuyển nhân viên gửi tay, tin nhóm và tin thử).
   */
  async thongKe(tuIn: unknown, denIn: unknown) {
    const tu = String(tuIn ?? '').trim(), den = String(denIn ?? '').trim();
    for (const d of [tu, den]) if (d && !ngayHopLe(d)) throw new BadRequestException('Ngày không hợp lệ (dạng yyyy-mm-dd).');
    if (tu && den && tu > den) throw new BadRequestException('"Từ ngày" phải trước hoặc bằng "đến ngày".');
    const createdAt = { ...(tu ? { gte: dauNgayVN(tu) } : {}), ...(den ? { lt: new Date(dauNgayVN(den).getTime() + 86400e3) } : {}) };
    const all = await this.prisma.student.findMany({ where: { status: { not: 'Lưu trữ' }, createdAt, ...KHONG_HANG_A }, select: { id: true, data: true } });
    const ids = all.filter((s) => (s.data as any)?.hoSoThu !== true).map((s) => s.id);
    const [nhan, tt] = await Promise.all([ids.length ? this.prisma.n8nJob.findMany({ where: { studentId: { in: ids }, ok: true, channel: { in: ['oa', 'zbs'] }, NOT: { jobCode: { contains: ':thu-' } } }, select: { studentId: true }, distinct: ['studentId'] }) : [], this.trangThai(ids)]);
    const dem = { quan_tam: 0, bo: 0, chua: 0 }, ngay = new Map<string, number>();
    for (const v of tt.values()) { dem[v.trang_thai]++; if (v.quan_tam_luc) { const d = ngayVN(new Date(v.quan_tam_luc)); ngay.set(d, (ngay.get(d) ?? 0) + 1); } }
    return { tu, den, tong_hoc_vien: ids.length, ho_so_thu_bo_ra: all.length - ids.length, da_nhan_tin: nhan.length, da_quan_tam: dem.quan_tam, da_bo_quan_tam: dem.bo, chua_quan_tam: dem.chua,
      ty_le: nhan.length ? Math.round((dem.quan_tam / nhan.length) * 1000) / 10 : null, moi_theo_ngay: [...ngay].sort((a, b) => b[0].localeCompare(a[0])).map(([d, so]) => ({ ngay: d, so })) };
  }

  /** user_id của học viên nếu còn trong khung cho phép gửi tin tư vấn. */
  async usable(studentId: number): Promise<{ id: number; userId: string } | null> {
    if (!studentId) return null;
    const c = await this.prisma.zaloContact.findFirst({ where: { studentId, following: true }, orderBy: { lastInteractAt: 'desc' } });
    return c && windowOk(c.lastInteractAt, new Date(), await this.windowHours()) ? { id: c.id, userId: c.userId } : null;
  }
}

@Controller('zalo-oa')
export class ZaloContactController {
  constructor(private s: ZaloContactService) {}
  /** Địa chỉ nhận sự kiện của Zalo (cấu hình trong ứng dụng Zalo: https://<tên miền>/api/zalo-oa/webhook). */
  @Public() @Post('webhook') webhook(@Body() b: any, @Req() req: any, @Headers('x-zevent-signature') sig?: string) {
    const raw = req.rawBody ? Buffer.from(req.rawBody).toString('utf8') : JSON.stringify(b ?? {});
    return this.s.handle(b, raw, sig);
  }
  @Public() @Get('webhook') ping() { return { ok: true }; }
  @OfficeOnly() @Get('status') status() { return this.s.status(); }
  @OfficeOnly() @Get('thong-ke') thongKe(@Query('tu') tu: string, @Query('den') den: string) { return this.s.thongKe(tu, den); }
  @OfficeOnly() @Get('contacts') list() { return this.s.list(); }
  @OfficeOnly() @Post('contacts/:id/link') link(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.link(u, id, String(b?.ref ?? '')); }
  @OfficeOnly() @Post('contacts/:id/unlink') unlink(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.unlink(u, id); }
}
