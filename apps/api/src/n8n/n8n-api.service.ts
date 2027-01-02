import { noiOChoN8n, ruocCfg } from '../common/diem-den';
import { BadRequestException, CanActivate, Body, ConflictException, Controller, ExecutionContext, Get, HttpException, HttpStatus, Injectable, Logger, NotFoundException, Post, Query, Res, UseGuards } from '@nestjs/common';
import { cccdCuoi, publicOrigin, taiKhoanCccd } from '../common/tin-text';
import { PrismaService } from '../prisma/prisma.service';
import { Public } from '../auth/decorators';
import { AuthUser } from '../auth/access';
import { TheoryService } from '../sessions/theory.service';
import { SanThoPublicService } from '../booking/san-tho-public.service';
import { GhepRuocPublicService } from '../booking/ghep-ruoc-public.service';
import { makeSanThoToken, expDate } from '../common/san-tho-link';
import { jwtSecret } from '../auth/auth.service';
import { N8nHookService } from './n8n-hook.service';
import { firstInstallmentPaid, hangLabel, hvIdOf, onlineLicenseOk, parseHvId, phoneTail } from '../common/n8n-api';
import { INACTIVE_STATUSES } from '../common/constants';
import { paidAmount } from '../common/student-rules';
import { sanThoMoTu, theoryLicenseOk } from '../common/theory';
import { ProgressService } from '../common/progress.service';
import { PROGRESS_ALERT_TITLE } from '../common/progress-alert';
import { N8nXacNhanService } from './n8n-xac-nhan.service';
import { CHO_GHEP_RUOC_JOB, GHEP_RUOC_JOB, overdueRideJob, ridesForSessions } from './ghep-ruoc-dat.data';
import { GHEP_RUOC_KEY, normalizeGhepRuoc } from '../common/ghep-ruoc';
import { lessonEndsOf, pickupLine, pickupRideInfos, pickupRuocOut } from '../sessions/pickup-info';
import { hookUrlError } from '../common/n8n-payload';
import { LinkKhoaService } from '../common/link-khoa.service';
import { duLieuLink, maThongBao, nhomCua, tinCuaNhom } from '../common/link-khoa';
import { BO_QUA_CAN_NGUOI, boQuaText, denLucHoiTreoGio, BO_QUA_LY_DO, HO_SO_MOI_JOB, THONG_BAO_KHOA_JOB, normalizeXacNhanLich, tkLinkData } from '../common/n8n-jobs';
import { N8nKhoaService } from './n8n-khoa.service';
import { khoaOf } from '../common/khoa-info';
import { TinLamMoiService } from '../common/tin-lam-moi.service';
import { eventOf, kindOfText } from '../common/zalo-queue';
import { isoDow } from '../common/week-booking';
import { inviteStreak } from '../common/week-streak';
import { SAN_THO_DD_JOB, TK_DEFAULT, normalizeTuHuyDoi, KENH_GUI_VALUES, normalizeKenhGui, normalizeGiaZbsLoai, NOTICE_JOB_KINDS, N8N_RULES, NOTICE_SKIP_TYPES, BUOI_CODE_RE, buoiCode, buoiLoai, buoiText, JOB_KINDS, JobHistory, N8nRules, due, daysBetween, STUDENT_JOB_KINDS, StudentFacts, StudentJobKind, normalizeN8nRules, pickStudentJob, TK_JOB, TkConfig, TkFacts, dueTk, normalizeTkConfig, tkIds, tkLinkOk, tkActiveLink, tkOtherLink, PROGRESS_STAFF_JOB } from '../common/n8n-jobs';
import { SettingsService } from '../common/settings.service';
import { NotifyService } from '../common/notify.service';
import { AttendanceService } from '../sessions/attendance.service';
import { QueueItem, composeZaloText, eventOfAny, isTheoryTin, itemPast, liveItems } from '../common/zalo-queue';
import { ZaloQueueService } from '../common/zalo-queue.service';
import { tinDoiHuy, tinTraLai } from '../common/tin-tra-lai';
import { N8nExtraService } from './n8n-extra.service';
import { BaoTayService } from './bao-tay.service';
import { daChuyenDat, duSanTho, sanThoToiDa } from '../common/san-tho-dat';
import { TEN_THU, dmy } from '../common/giai-thich-tin';
import { normalizeLoaiBat, LOAI_BAT_DEFAULT } from '../common/n8n-jobs';
import { staffZaloAll, staffZaloOne } from '../common/progress-alert';
import { TestEnvService } from '../common/test-env.service';
import { testAllowsGroupText, testAllowsHv } from '../common/test-env';
import { gioVN, zaloBaoQuanTam } from '../common/zalo-quan-tam';
import { JobsService } from '../jobs/jobs.service';
import { DEFAULT_THEORY } from '../common/theory';
import { SCHOOLS_KEY, normalizeSchools } from '../common/schools';
import { AuditService } from '../common/audit.service';
import { AdminOnly, CurrentUser } from '../auth/decorators';
import { cauLoi, loiMocNhac } from '../common/moc-nhac';
import type { GiaiIn } from '../common/giai-thich-tin';
import { Put } from '@nestjs/common';
import { ACTIVE_FOR_TRAINING } from '../common/constants';
import { addDays, dateToDb, dbToDate, isDate, nowVN, toMinutes } from '../common/time';

/** Hồ sơ chưa vào học (chưa chuyển "Đang học"): đã đóng đủ đợt 1 thì vẫn được mời / đăng ký lý thuyết và nhắc buổi lý thuyết (T1). */
const PRE_STUDY = ['Mới tiếp nhận', 'Chờ bổ sung', 'Đã duyệt hồ sơ'];
const preStudy = (st: { status: string }) => PRE_STUDY.includes(st.status);
const SYSTEM: AuthUser = { accountId: 0, role: 'admin', entityId: 0, name: 'n8n (Zalo)', username: 'n8n', superAdmin: false, modulePermissions: null };
export const err = (status: number, code: string, message: string, extra: Record<string, unknown> = {}) => new HttpException({ message, code, ...extra }, status);
const dataOf = (s: any): Record<string, any> => (s?.data && typeof s.data === 'object' && !Array.isArray(s.data) ? s.data : {});

/** Số lần gửi SAI khóa tối đa trong 10 phút: mỗi địa chỉ nguồn 20 lần, toàn hệ thống 200 lần. Khóa ĐÚNG không bao giờ bị chặn bởi giới hạn này. */
export const KEY_FAIL_PER_IP = 20, KEY_FAIL_TOTAL = 200, KEY_FAIL_WINDOW_MS = 600_000;

/** Mọi API n8n gọi vào: khóa x-schedule-key đã nhập ở CMS + giới hạn 300 lần/phút (khóa đúng) + chặn dò khóa (khóa sai). */
@Injectable()
export class N8nKeyGuard implements CanActivate {
  private hits: number[] = [];
  private fails = new Map<string, number[]>();
  constructor(private hook: N8nHookService) {}
  private ipOf(req: any): string { const h = req.headers || {}; return String(h['cf-connecting-ip'] || String(h['x-forwarded-for'] || '').split(',')[0] || req.ip || '?').trim().slice(0, 64); }
  /** Ghi một lần sai khóa; trả true nếu đã vượt giới hạn. */
  private failed(ip: string, now: number): boolean {
    const mine = (this.fails.get(ip) ?? []).filter((t) => now - t < KEY_FAIL_WINDOW_MS); mine.push(now); this.fails.set(ip, mine);
    if (this.fails.size > 500) for (const [k, v] of this.fails) if (!v.some((t) => now - t < KEY_FAIL_WINDOW_MS)) this.fails.delete(k);
    let total = 0; for (const v of this.fails.values()) total += v.filter((t) => now - t < KEY_FAIL_WINDOW_MS).length;
    return mine.length > KEY_FAIL_PER_IP || total > KEY_FAIL_TOTAL;
  }
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    if (!(await this.hook.verifyKey(req.headers?.['x-schedule-key']))) {
      if (this.failed(this.ipOf(req), Date.now())) throw err(HttpStatus.TOO_MANY_REQUESTS, 'qua_nhanh', 'Sai khóa quá nhiều lần, vui lòng thử lại sau ít phút.');
      throw err(401, 'sai_khoa', 'Sai hoặc thiếu khóa x-schedule-key.');
    }
    const now = Date.now(); this.hits = this.hits.filter((t) => now - t < 60_000);
    if (this.hits.length >= 300) throw err(HttpStatus.TOO_MANY_REQUESTS, 'qua_nhanh', 'Gọi quá nhanh, vui lòng thử lại sau ít giây.');
    this.hits.push(now);
    return true;
  }
}

/** Kết quả xét "chọn lịch theo tuần" của một loại mời; `vi` = lý do hôm đó chưa mời. */
export type TuanGate = { ok: boolean; du: Record<string, any>; tuan: boolean; vi?: 'dung_moi' | 'cho_thu' | 'du_tuan'; ngayMoi?: number[] };

@Injectable()
export class N8nApiService {
  private log = new Logger('N8nApi');
  constructor(private prisma: PrismaService, private theory: TheoryService, private sanTho: SanThoPublicService, private ghepRuoc: GhepRuocPublicService, private progress: ProgressService, private settings: SettingsService, private audit: AuditService, private notify: NotifyService, private attendance: AttendanceService, private jobs: JobsService, private testEnv: TestEnvService, private extra: N8nExtraService, private xacNhan: N8nXacNhanService, private khoa: N8nKhoaService, private tinMoi: TinLamMoiService, private hangDoi: ZaloQueueService, private linkKhoa: LinkKhoaService, private baoTay: BaoTayService) {}

  /** Mốc đang dùng. Mốc mời sân thô lấy từ cài đặt "tự mở học sân thô sau N ngày" (một nơi duy nhất; 0 = chỉ sau khi xong lý thuyết nên dùng mốc mặc định). */
  async rules(): Promise<N8nRules> {
    const r = normalizeN8nRules(await this.settings.get('n8n_rules', null)), early = (await this.theory.config()).earlyAfterDays;
    return { ...r, sanThoAfterTheoryDays: early > 0 ? early : N8N_RULES.sanThoAfterTheoryDays };
  }
  /** Nhắc buổi học trước bao nhiêu ngày. */
  async nhacTruoc(): Promise<number> { return (await this.jobs.scheduleConfig()).classReminder.daysBefore; }
  /** Màn hình CMS: tất cả mốc ở một chỗ. Mốc sân thô và số ngày nhắc buổi học được lưu ở cài đặt gốc của chúng (lịch lý thuyết, lịch gửi thông báo), thẻ này đọc và ghi thẳng vào đó. */
  async rulesView() {
    const r = normalizeN8nRules(await this.settings.get('n8n_rules', null));
    return { remindEveryDays: r.remindEveryDays, maxReminders: r.maxReminders, sanThoAfterTheoryDays: (await this.theory.config()).earlyAfterDays, treoGioAfterSanThoDays: r.treoGioAfterSanThoDays, treoGioSauXongLyThuyetNgay: r.treoGioSauXongLyThuyetNgay, chiGuiTuNgay: r.chiGuiTuNgay, docWarnDays: r.docWarnDays, noticeMaxAgeHours: r.noticeMaxAgeHours, nhacLichTruocNgay: (await this.jobs.scheduleConfig()).classReminder.daysBefore, hoiTkTreoGioDays: r.hoiTkTreoGioDays, hoiLaiTkDays: r.hoiLaiTkDays, tkTreoGio: await (async () => { const c = await this.tkConfig(); return { ...c, matKhau: '', coMatKhau: true, laMacDinh: c.matKhau === TK_DEFAULT.matKhau }; })(), treoGioSauLyThuyetNgay: r.treoGioSauLyThuyetNgay, loaiBat: r.loaiBat, boQuaNgay: r.boQuaNgay, giaZbs: r.giaZbs, kenhGui: r.kenhGui, giaZbsLoai: r.giaZbsLoai, tuHuyDoi: r.tuHuyDoi, xacNhanLich: r.xacNhanLich, guiThuWebhook: r.guiThuWebhook, guiNhanhWebhook: r.guiNhanhWebhook, sanThoCanDiemDanh: await this.progress.sanThoCanDiemDanh(), hoSoMoiGoiCuoi: await this.xacNhan.hsmGoiCuoi() };
  }
  /** Cấu hình hỏi tài khoản học treo giờ (link, mật khẩu mặc định, công tắc, hồ sơ thử). */
  async tkConfig(): Promise<TkConfig> { return normalizeTkConfig(await this.settings.get('n8n_tk_treo_gio', null)); }
  /** Kiểm tra cấu hình gửi lên trước khi lưu; trả cấu hình đã chuẩn hóa. */
  private async checkTk(raw: any): Promise<TkConfig> {
    const link = String(raw?.link ?? '').trim(), link2 = String(raw?.link2 ?? '').trim(), dangDung = Number(raw?.dangDung) === 2 ? 2 : 1, enabled = raw?.enabled === true;
    const same = (a: string, b: string) => a.replace(/\/+$/, '').toLowerCase() === b.replace(/\/+$/, '').toLowerCase();
    const zoom = String((await this.theory.config()).online.joinUrl ?? '').trim();
    for (const [n, l] of [[1, link], [2, link2]] as [number, string][]) {
      if (l && !tkLinkOk(l)) throw new BadRequestException(`Link ${n} phải bắt đầu bằng http:// hoặc https://`);
      if (l && zoom && same(l, zoom)) throw new BadRequestException(`Link ${n} là link Zoom lý thuyết với giáo viên. Hãy nhập link website học treo giờ do Bộ cấp.`);
    }
    if (link && link2 && same(link, link2)) throw new BadRequestException('Link 1 và link 2 đang trùng nhau.');
    const active = dangDung === 2 ? link2 : link, other = dangDung === 2 ? link : link2;
    if (!active && other) throw new BadRequestException(`Link ${dangDung} (đang dùng) chưa nhập. Hãy nhập link này hoặc chọn dùng link còn lại.`);
    if (enabled && !active) throw new BadRequestException('Cần nhập link website học treo giờ trước khi bật hỏi tài khoản.');
    const matKhau = String(raw?.matKhau ?? '').trim() ? raw.matKhau : (await this.tkConfig()).matKhau;   // GET không trả mật khẩu: để trống = giữ mật khẩu đang lưu
    return normalizeTkConfig({ ...raw, link, link2, dangDung, enabled, matKhau });
  }
  async saveRules(u: AuthUser, body: any) {
    const loi = loiMocNhac(body);
    if (Object.keys(loi).length) throw new BadRequestException({ message: cauLoi(loi), loi });   // ô nhập sai: báo đúng ô, không lưu gì
    const tk = body?.tkTreoGio === undefined ? null : await this.checkTk(body.tkTreoGio);
    const cur = normalizeN8nRules(await this.settings.get('n8n_rules', null));
    // Khóa mới: thiếu trong yêu cầu thì GIỮ giá trị đang lưu (không đưa về mặc định); loaiBat gửi từng phần thì gộp vào giá trị đang lưu.
    const r = normalizeN8nRules({ ...body, treoGioSauLyThuyetNgay: body?.treoGioSauLyThuyetNgay === undefined ? cur.treoGioSauLyThuyetNgay : body.treoGioSauLyThuyetNgay, loaiBat: { ...cur.loaiBat, ...(body?.loaiBat && typeof body.loaiBat === 'object' ? body.loaiBat : {}) } }), num = (v: unknown, def: number, min: number, max: number) => { const n = Math.trunc(Number(v)); return v === undefined || v === null || String(v).trim() === '' || !Number.isFinite(n) || n < min || n > max ? def : n; };
    r.boQuaNgay = body?.boQuaNgay === undefined ? cur.boQuaNgay : normalizeN8nRules({ boQuaNgay: body.boQuaNgay }).boQuaNgay;
    r.treoGioSauXongLyThuyetNgay = body?.treoGioSauXongLyThuyetNgay === undefined ? cur.treoGioSauXongLyThuyetNgay : normalizeN8nRules({ treoGioSauXongLyThuyetNgay: body.treoGioSauXongLyThuyetNgay }).treoGioSauXongLyThuyetNgay;
    if (String(body?.chiGuiTuNgay ?? '').trim() && !r.chiGuiTuNgay) throw new BadRequestException('Ngày "Chỉ gửi cho học viên nhập từ ngày" không hợp lệ.');   // sai ngày mà lưu thành trống là gửi cho mọi học viên
    r.chiGuiTuNgay = body?.chiGuiTuNgay === undefined ? cur.chiGuiTuNgay : r.chiGuiTuNgay;
    r.giaZbs = body?.giaZbs === undefined ? cur.giaZbs : normalizeN8nRules({ giaZbs: body.giaZbs }).giaZbs;
    // Kênh gửi và giá ZBS theo loại: gửi từng phần được, thiếu khóa thì giữ giá trị đang lưu.
    r.xacNhanLich = normalizeXacNhanLich({ ...cur.xacNhanLich, ...(body?.xacNhanLich && typeof body.xacNhanLich === 'object' ? body.xacNhanLich : {}) });
    r.guiThuWebhook = body?.guiThuWebhook === undefined ? cur.guiThuWebhook : String(body.guiThuWebhook ?? '').trim().slice(0, 300);
    r.guiNhanhWebhook = body?.guiNhanhWebhook === undefined ? cur.guiNhanhWebhook : String(body.guiNhanhWebhook ?? '').trim().slice(0, 300);
    if (r.guiNhanhWebhook) { const bad = hookUrlError(r.guiNhanhWebhook); if (bad) throw new BadRequestException(`Địa chỉ webhook gửi nhanh: ${bad}`); }
    if (r.guiThuWebhook) { const bad = hookUrlError(r.guiThuWebhook); if (bad) throw new BadRequestException(`Địa chỉ webhook trang thử tin: ${bad}`); }
    if (r.xacNhanLich.webhook) { const bad = hookUrlError(r.xacNhanLich.webhook); if (bad) throw new BadRequestException(`Địa chỉ webhook tin xác nhận lịch: ${bad}`); }
    if (r.xacNhanLich.webhookKhoa) { const bad = hookUrlError(r.xacNhanLich.webhookKhoa); if (bad) throw new BadRequestException(`Địa chỉ webhook tin khai giảng: ${bad}`); }
    if (r.xacNhanLich.webhookHoSoMoi) { const bad = hookUrlError(r.xacNhanLich.webhookHoSoMoi); if (bad) throw new BadRequestException(`Địa chỉ webhook tin hồ sơ mới: ${bad}`); }
    // Tự hủy / đổi: gửi từng phần được (khóa thiếu giữ giá trị đang lưu); khi lưu "chiHoSo" trống thì áp cho mọi học viên.
    r.tuHuyDoi = normalizeTuHuyDoi({ ...cur.tuHuyDoi, ...(body?.tuHuyDoi && typeof body.tuHuyDoi === 'object' ? body.tuHuyDoi : {}) });
    const kgIn = body?.kenhGui && typeof body.kenhGui === 'object' ? Object.fromEntries(Object.entries(body.kenhGui).filter(([, v]) => (KENH_GUI_VALUES as readonly string[]).includes(v as string))) : {};   // giá trị lạ bị bỏ qua, giữ giá trị đang lưu
    r.kenhGui = normalizeKenhGui({ ...cur.kenhGui, ...kgIn });
    r.giaZbsLoai = normalizeGiaZbsLoai({ ...cur.giaZbsLoai, ...(body?.giaZbsLoai && typeof body.giaZbsLoai === 'object' ? body.giaZbsLoai : {}) });
    // Bật lại một loại: ghi mốc để tin tạo trước đó KHÔNG gửi bù; tắt thì xóa mốc.
    r.batTu = { ...cur.batTu };
    for (const k of Object.keys(r.loaiBat)) { if (r.loaiBat[k] && cur.loaiBat[k] === false) r.batTu[k] = new Date().toISOString(); else if (!r.loaiBat[k]) delete r.batTu[k]; }
    await this.settings.set(u, 'n8n_rules', r);
    if (tk) await this.settings.set(u, 'n8n_tk_treo_gio', tk);
    await this.theory.setEarlyAfterDays(u, num(body?.sanThoAfterTheoryDays, DEFAULT_THEORY.earlyAfterDays, 0, 60));
    const sch = await this.jobs.scheduleConfig(), days = num(body?.nhacLichTruocNgay, 1, 0, 14);
    if (sch.classReminder.daysBefore !== days) await this.jobs.saveSchedule(u, { ...sch, classReminder: { ...sch.classReminder, daysBefore: days } });
    await this.audit.log(u, 'config', 'bao-n8n', 0, 'Mốc nhắc việc cho n8n').catch(() => undefined);
    return this.rulesView();
  }

  /** Tìm học viên theo hv_id (ưu tiên) hoặc số điện thoại. */
  async student(hvId: unknown, sdt: unknown) {
    const id = parseHvId(hvId);
    if (String(hvId ?? '').trim() && !id) throw err(400, 'du_lieu_sai', 'hv_id không hợp lệ.');
    if (id) {
      const st = await this.prisma.student.findUnique({ where: { id } });
      if (!st) throw err(404, 'khong_thay_hoc_vien', 'Không tìm thấy học viên.');
      return st;
    }
    const tail = phoneTail(sdt);
    if (!tail) throw err(400, 'du_lieu_sai', 'Cần hv_id hoặc sdt hợp lệ.');
    const found = await this.prisma.student.findMany({ where: { phone: { contains: tail.slice(-3) } } });
    const hit = found.filter((s) => phoneTail(s.phone) === tail);
    const active = hit.filter((s) => !INACTIVE_STATUSES.includes(s.status));
    const pick = active.length ? active : hit;
    if (!pick.length) throw err(404, 'khong_thay_hoc_vien', 'Không tìm thấy học viên.');
    if (pick.length > 1) throw err(409, 'nhieu_hoc_vien', `Có nhiều học viên dùng số điện thoại này, hãy gửi hv_id: ${pick.slice(0, 10).map((s) => `${hvIdOf(s.id)} (${s.fullName})`).join('; ')}.`);
    return pick[0];
  }

  /**
   * API 8: n8n ghi Zalo ID khi học viên nhắn OA hoặc bấm nút. Khớp học viên theo hv_id hoặc 9 số cuối SĐT; trùng nhiều hồ sơ thì báo 409 kèm danh sách hv_id
   * (không tự đoán). Một Zalo ID chỉ gắn một học viên: đã gắn cho người khác thì 409, không cướp. `quan_tam: false` = học viên đã bỏ quan tâm OA.
   */
  /**
   * Zalo ID đang gắn hồ sơ khác: còn được chuyển sang hồ sơ `st` không?
   * Được khi hồ sơ cũ đã bị xóa, hoặc đang Lưu trữ/Nghỉ/Đã thi đạt/Đã cấp GPLX (học viên học nâng hạng) và có cùng 9 số cuối SĐT với hồ sơ mới. Hồ sơ cũ đang hoạt động thì không.
   */
  private async zaloTransferable(ownerId: number, st: { id: number; phone: string | null }): Promise<{ ok: boolean; why: string }> {
    if (!ownerId || ownerId === st.id) return { ok: true, why: '' };
    const old = await this.prisma.student.findUnique({ where: { id: ownerId }, select: { id: true, status: true, phone: true, profileCode: true } });
    if (!old) return { ok: true, why: `hồ sơ cũ #${ownerId} đã bị xóa` };
    const last9 = (p: string | null) => String(p ?? '').replace(/\D/g, '').slice(-9);
    if (['Lưu trữ', 'Nghỉ', 'Đã thi đạt', 'Đã cấp GPLX'].includes(old.status) && last9(old.phone).length === 9 && last9(old.phone) === last9(st.phone)) return { ok: true, why: `hồ sơ cũ ${old.profileCode || '#' + old.id} đang "${old.status}", cùng số điện thoại` };
    return { ok: false, why: '' };
  }

  async saveZaloId(b: any) {
    const zalo = String(b?.zalo_id ?? '').trim();
    if (!/^\d{5,30}$/.test(zalo)) throw err(400, 'du_lieu_sai', 'zalo_id phải là dãy số.');
    if (b?.quan_tam !== undefined && typeof b.quan_tam !== 'boolean') throw err(400, 'du_lieu_sai', 'quan_tam phải là true hoặc false.');
    const st = await this.student(b?.hv_id, b?.sdt), follow = b?.quan_tam !== false;
    const at = b?.luc ? new Date(String(b.luc)) : new Date(), when = Number.isNaN(at.getTime()) || at.getTime() > Date.now() ? new Date() : at;   // giờ ở tương lai: lấy giờ hiện tại, để lần báo sau không bị coi là cũ
    const c = await this.prisma.zaloContact.findUnique({ where: { userId: zalo } });
    if (c && c.studentId !== 0 && c.studentId !== st.id) {
      const t = await this.zaloTransferable(c.studentId, st);
      if (!t.ok) throw err(409, 'zalo_id_da_gan', 'Zalo ID này đã gắn cho học viên khác.');
      await this.audit.log(SYSTEM, 'update', 'hoc-vien', st.id, `Chuyển Zalo ID sang hồ sơ này (${t.why})`).catch(() => undefined);
    }
    const cu = !!c?.followUpdatedAt && c.followUpdatedAt > when;   // báo muộn, cũ hơn trạng thái đang có: chỉ gắn hồ sơ, không đổi trạng thái
    const tt = zaloBaoQuanTam(c, follow, when), gap = !follow ? {} : { lastInteractAt: c?.lastInteractAt && c.lastInteractAt > when ? c.lastInteractAt : when };   // bỏ quan tâm không phải là một lần tương tác
    if (!c) await this.prisma.zaloContact.create({ data: { userId: zalo, studentId: st.id, ...tt.data, ...gap } });
    else await this.prisma.zaloContact.update({ where: { userId: zalo }, data: { studentId: st.id, ...(cu ? {} : { ...tt.data, ...gap }) } });
    if (!cu && tt.doi) await this.audit.log(SYSTEM, 'update', 'hoc-vien', st.id, `${follow ? 'Quan tâm' : 'Bỏ quan tâm'} Zalo OA lúc ${gioVN(when)}`).catch(() => undefined);
    return { ok: true, hv_id: hvIdOf(st.id), quan_tam_oa: cu ? c!.following : follow, ...(cu ? { bo_qua: true, ly_do: 'Đã có trạng thái mới hơn.' } : {}) };
  }

  /**
   * Chống xử lý trùng: cùng request_id thì trả đúng kết quả lần đầu.
   * `chiNhoThanhCong`: lần trước không thành công (`ok: false` hoặc lỗi 4xx) thì gửi lại được xử lý lại từ đầu; chỉ dùng cho việc không để lại gì khi không thành công.
   */
  private lastClean = 0;
  /** request_id được nhớ 30 ngày; dọn bản ghi cũ hơn, tối đa mỗi giờ một lần, không chặn yêu cầu đang xử lý. */
  private cleanOld() {
    if (Date.now() - this.lastClean < 3_600_000) return;
    this.lastClean = Date.now();
    void this.prisma.n8nRequest.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 30 * 86_400_000) } } }).catch(() => undefined);
  }
  async once<T>(requestId: unknown, endpoint: string, run: () => Promise<T>, okStatus = 201, chiNhoThanhCong = false): Promise<{ status: number; body: any }> {
    this.cleanOld();
    const rid = String(requestId ?? '').trim();
    if (!/^[\w.:-]{6,100}$/.test(rid)) throw err(400, 'thieu_request_id', 'Cần request_id (6–100 ký tự chữ, số, - _ . :).');
    try { await this.prisma.n8nRequest.create({ data: { requestId: rid, endpoint } }); }
    catch {
      const old = await this.prisma.n8nRequest.findUnique({ where: { requestId: rid } });
      if (old && old.endpoint === endpoint && old.status > 0) return { status: old.status, body: old.response };
      throw err(409, 'dang_xu_ly', 'Yêu cầu này đang được xử lý hoặc request_id đã dùng cho việc khác.');
    }
    try {
      const body = await run();
      if (chiNhoThanhCong && (body as any)?.ok === false) await this.prisma.n8nRequest.delete({ where: { requestId: rid } });
      else await this.prisma.n8nRequest.update({ where: { requestId: rid }, data: { status: okStatus, response: body as any } });
      return { status: okStatus, body };
    } catch (e) {
      if (e instanceof HttpException && e.getStatus() < 500) {
        const r: any = e.getResponse();
        const body = { message: r?.message ?? e.message, ...(typeof r?.code === 'string' ? { code: r.code } : {}), ...(Array.isArray(r?.cac_buoi) ? { cac_buoi: r.cac_buoi } : {}) };
        if (chiNhoThanhCong) await this.prisma.n8nRequest.delete({ where: { requestId: rid } });
        else await this.prisma.n8nRequest.update({ where: { requestId: rid }, data: { status: e.getStatus(), response: body as any } });
        return { status: e.getStatus(), body };
      }
      await this.prisma.n8nRequest.delete({ where: { requestId: rid } }).catch(() => undefined); // lỗi hệ thống: cho phép gọi lại
      throw e;
    }
  }

  private shape(plan: any) {
    const cac = (plan.sessions as any[]).map((s, i) => ({ stt: i + 1, ngay: s.date, bat_dau: s.start, ket_thuc: s.end }));
    const first = (plan.sessions as any[])[0];
    return { cac_buoi: cac, link_hoc: plan.mode === 'online' ? String(first?.joinUrl || plan.modes?.online?.joinUrl || '') : '', dia_chi: plan.mode === 'offline' ? String(first?.place || plan.modes?.offline?.place || '') : '' };
  }

  /** API 3: đăng ký học lý thuyết, xếp ngay đủ số buổi, không báo học viên. */
  async enrollTheory(body: any) {
    const hinh = String(body?.hinh_thuc ?? '');
    if (hinh !== 'online' && hinh !== 'truc_tiep') throw err(400, 'du_lieu_sai', 'hinh_thuc chỉ nhận online hoặc truc_tiep.');
    const mode = hinh === 'online' ? ('online' as const) : ('offline' as const);
    const st = await this.student(body?.hv_id, body?.sdt);
    const cfg = await this.theory.config();
    if (!cfg.enabled) throw err(409, 'chua_du_dieu_kien', 'Trung tâm chưa mở lịch học lý thuyết cố định.');
    if (INACTIVE_STATUSES.includes(st.status)) throw err(409, 'chua_du_dieu_kien', 'Hồ sơ đang bảo lưu, nghỉ hoặc đã lưu trữ nên chưa đăng ký lý thuyết được.');
    if (!theoryLicenseOk(cfg, st.licenseClass)) throw err(409, 'khong_hoc_ly_thuyet', `Hạng ${st.licenseClass || '(chưa chọn)'} không học lý thuyết theo lịch cố định.`);
    const th = dataOf(st).theory as { mode?: string } | undefined;
    if (th?.mode) {
      const cur = await this.theory.planOf(st.id);
      throw err(409, 'da_dang_ky', `Học viên đã đăng ký học lý thuyết ${th.mode === 'online' ? 'online' : 'trực tiếp'}.`, { cac_buoi: this.shape(cur).cac_buoi });
    }
    if (mode === 'online' && !onlineLicenseOk(st.licenseClass, st.currentLicense)) throw err(409, 'khong_ho_tro_online', 'Hạng này chỉ học lý thuyết trực tiếp, không học online.');
    const a = await this.prisma.payment.aggregate({ where: { studentId: st.id }, _sum: { amount: true }, _count: { _all: true } });
    const paid = paidAmount(dataOf(st).openingPaid, Number(a._sum.amount ?? 0), a._count._all, dataOf(st).paidLegacy);
    if (!firstInstallmentPaid(Number(st.tuitionTotal), paid, Array.isArray(st.feeSchedule) ? (st.feeSchedule as any) : [])) throw err(409, 'chua_du_dieu_kien', 'Học viên chưa đóng học phí lần 1 nên chưa đăng ký lý thuyết được.');
    // đặc tả: buổi đầu là buổi gần nhất chưa diễn ra; đăng ký trước giờ học thì tính luôn buổi hôm đó (không áp "giờ báo trước" của lịch lý thuyết)
    try { await this.theory.enroll(SYSTEM, st.id, mode, { notify: false, leadHours: 0 }); }
    catch (e) { if (e instanceof BadRequestException) throw err(409, 'khong_xep_duoc', String((e.getResponse() as any)?.message ?? e.message)); throw e; }
    const plan = await this.theory.planOf(st.id);
    return { hinh_thuc: hinh, ...this.shape(plan) };
  }

  /** API 5: học viên báo đã treo đủ giờ / cần hỗ trợ. Chỉ đánh dấu chờ nhân viên xác nhận, KHÔNG tự ghi nhận hoàn thành. */
  async treoGio(body: any) {
    const trangThai = String(body?.trang_thai ?? '');
    if (trangThai !== 'da_xong' && trangThai !== 'can_ho_tro') throw err(400, 'du_lieu_sai', 'trang_thai chỉ nhận da_xong hoặc can_ho_tro.');
    const st = await this.student(body?.hv_id, body?.sdt);
    await this.prisma.student.update({ where: { id: st.id }, data: { data: { ...dataOf(st), treoGio: { trang_thai: trangThai, at: new Date().toISOString() } } as any } });
    const title = trangThai === 'da_xong' ? 'Học viên báo đã treo đủ giờ' : 'Học viên cần hỗ trợ treo giờ';
    const msg = `${st.fullName}: ${trangThai === 'da_xong' ? 'tự báo đã học đủ giờ online, cần kiểm tra và xác nhận ở trang Tiến độ.' : 'cần hỗ trợ học online, hãy liên hệ.'}`;
    const key = `treo-${st.id}-${trangThai}-${nowVN().date}`;
    await this.notify.send('admin', 0, 'schedule', title, msg, `${key}-admin`).catch(() => false);
    if (st.ownerId) await this.notify.send('sap_lich', st.ownerId, 'schedule', title, msg, `${key}-owner`).catch(() => false);
    await this.audit.log(SYSTEM, 'update', 'hoc-vien', st.id, title).catch(() => undefined);
    return { ok: true };
  }

  /** API 7: học viên trả lời đã có / chưa có tài khoản học online treo giờ. Chỉ ghi nhận trên hồ sơ: da_co → ngừng hỏi; chua_co → đánh dấu cần cấp tài khoản và hỏi lại sau hoiLaiTkDays ngày. */
  async tkTreoGio(body: any) {
    const tt = String(body?.trang_thai ?? '');
    if (tt !== 'da_co' && tt !== 'chua_co') throw err(400, 'du_lieu_sai', 'trang_thai chỉ nhận da_co hoặc chua_co.');
    const st = await this.student(body?.hv_id, body?.sdt), cur = dataOf(st).tkTreoGio as { trang_thai?: string; at?: string } | undefined;
    // bấm lặp lại cùng câu trả lời trong ngày: giữ mốc cũ để không đẩy lùi lần hỏi lại
    const same = cur?.trang_thai === tt && !!cur.at && this.vnDate(new Date(cur.at)) === nowVN().date;
    if (!same) await this.prisma.student.update({ where: { id: st.id }, data: { data: { ...dataOf(st), tkTreoGio: { trang_thai: tt, at: new Date().toISOString(), nguon: 'n8n' } } as any } });
    await this.audit.log(SYSTEM, 'update', 'hoc-vien', st.id, tt === 'da_co' ? 'Học viên báo đã có tài khoản học treo giờ' : 'Học viên báo chưa có tài khoản học treo giờ (cần cấp)').catch(() => undefined);
    return { ok: true };
  }

  /** Ngày VN (YYYY-MM-DD) của một thời điểm. */
  private vnDate(d: Date) { return new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 10); }

  /** Nội dung các việc vừa trả cho n8n ở API 1 (theo mã việc), để soạn tin cho nhân viên khi n8n báo không gửi được. */
  private duLieuViec = new Map<string, any>();
  /** API 1: mọi tin cần nhắn trong ngày (chỉ đọc; việc đã gửi thành công thì không trả lại, đủ số lần nhắc thì dừng). */
  /**
   * `preview`: xem trước như khi môi trường thử đã tắt (không lọc hồ sơ thử), trả thêm `giu` = các việc đang bị giữ chờ tin chào. `ghi`: n8n lấy việc thật (chỉ khi đó mới ghi: dọn tin lỗi thời, bắt đầu tính hạn giữ tin chào).
   */
  async pendingJobs(ngayIn: unknown, preview = false, ghi = false, tuy: { /** Chỉ xét các học viên này (khung "Tin Zalo" của hồ sơ); bỏ việc nhóm nhân viên. */ chi?: number[]; /** Ghi lại số liệu đã xét để giải thích vì sao từng loại tin chưa gửi (tra cứu đủ mọi mục, không chỉ mục đến hạn). */ giai?: Map<number, GiaiIn> } = {}) {
    const today = nowVN().date, ngay = ngayIn === undefined || ngayIn === '' ? today : String(ngayIn);
    if (!isDate(ngay)) throw err(400, 'du_lieu_sai', 'ngay phải có dạng YYYY-MM-DD.');
    const cfg = await this.theory.config(), rules = await this.rules(), bat = (k: string) => rules.loaiBat[k] !== false, thu = await this.extra.thuIds();
    // Hồ sơ chưa vào học: chỉ xét mời lý thuyết (T1)
    const students = await this.prisma.student.findMany({ where: { status: { in: [...ACTIVE_FOR_TRAINING, ...PRE_STUDY] }, ...(tuy.chi ? { id: { in: tuy.chi } } : {}) }, select: { status: true, id: true, createdAt: true, fullName: true, phone: true, cccd: true, licenseClass: true, tuitionTotal: true, feeSchedule: true, onlineHours: true, courseId: true, classId: true, classJoinedAt: true, data: true } });
    const ids = students.map((s) => s.id), lt = await this.theory.lichTom(ids), duoc = await this.testEnv.duocGui(ids, preview);   // duoc: không hạng A, A1; đúng hồ sơ thử / ngày nhập hồ sơ
    // Trước khi lấy tin chờ: học viên đã biết trường (khóa hoặc hồ sơ) mà chưa có tin link học online thì tạo tin; chỉ làm khi n8n lấy việc thật.
    if (ghi && ngay === today) { await this.linkKhoa.doiChieu(students.filter((s) => duoc.has(s.id)).map((s) => s.id)); await this.baoTay.doiSoat(today).catch((e) => this.log.warn('Việc nhân viên tự báo: ' + (e?.message ?? e))); }
    // n8n đã báo "bỏ qua" (trong boQuaNgay ngày): loại việc đó của học viên được bỏ qua để việc xếp kế tiếp được chọn (không chặn các tin khác).
    const skipMap = new Map<number, Set<string>>();
    for (const j of ids.length ? await this.prisma.n8nJob.findMany({ where: { channel: 'bo_qua', ok: false, studentId: { in: ids }, sentAt: { gte: new Date(Date.now() - rules.boQuaNgay * 86400e3) } }, select: { studentId: true, kind: true } }) : []) skipMap.set(j.studentId, new Set([...(skipMap.get(j.studentId) ?? []), j.kind]));
    const classIds = [...new Set(students.map((s) => s.classId).filter((x): x is number => !!x))];
    const classRows = (classIds.length ? await this.prisma.class.findMany({ where: { id: { in: classIds } }, select: { id: true, name: true, courseId: true, data: true } }) : []);
    const classCourse = new Map(classRows.map((c) => [c.id, c.courseId])), classKhoa = new Map(classRows.map((c) => [c.id, khoaOf(c.data)]));   // thông tin khóa: lý thuyết theo khóa, ngày chạy DAT
    // Lý thuyết xếp theo lớp: buổi cuối của lớp (dùng khi học viên không có lịch lý thuyết riêng)
    const ltLop = new Map((classIds.length ? await this.prisma.session.groupBy({ by: ['classId'], where: { type: 'Lý thuyết', classId: { in: classIds } }, _max: { date: true } }) : []).filter((x) => x._max.date).map((x) => [x.classId!, dbToDate(x._max.date!)]));
    const courseTitle = new Map((await this.prisma.course.findMany({ select: { id: true, title: true } })).map((c) => [c.id, c.title]));
    const hangOf = (s: (typeof students)[number]) => hangLabel(s.licenseClass, courseTitle.get(s.courseId ?? classCourse.get(s.classId ?? 0) ?? 0));
    const [pay, okJobs, zalo] = await Promise.all([
      this.prisma.payment.groupBy({ by: ['studentId'], where: { studentId: { in: ids } }, _sum: { amount: true }, _count: { _all: true } }),
      this.prisma.n8nJob.findMany({ where: { ok: true, studentId: { in: ids }, kind: { in: [...STUDENT_JOB_KINDS] } }, select: { studentId: true, kind: true, sentAt: true, jobCode: true } }),
      this.prisma.zaloContact.findMany({ where: { studentId: { in: ids }, following: true }, orderBy: [{ lastInteractAt: 'desc' }, { id: 'desc' }], select: { studentId: true, userId: true } }),
    ]);
    // Hỏi tài khoản treo giờ: chỉ khi đã bật ở CMS và có link (link chung, hoặc link của trường đào tạo); lượt đã gửi thành công của từng học viên để tính chu kỳ.
    // Chỉ hỏi học viên ĐÃ NHẬN tin gửi link, tính từ ngày nhận; link trong tin là link của trường đang học.
    const tk = await this.tkConfig(), tkOnly = tkIds(tk.chiHoSo), schools = normalizeSchools(await this.settings.get(SCHOOLS_KEY, null));
    const tkOn = tk.enabled && bat('hoi_tk_treo_gio') && (!!tkActiveLink(tk) || schools.some((x) => !!x.link));
    const tkSent = new Map<number, Date[]>(); if (tkOn) for (const j of await this.prisma.n8nJob.findMany({ where: { ok: true, kind: TK_JOB, studentId: { in: ids } }, select: { studentId: true, sentAt: true } })) tkSent.set(j.studentId, [...(tkSent.get(j.studentId) ?? []), j.sentAt]);
    const nhanLink = tkOn ? await this.linkKhoa.ngayNhan(students.filter((s) => duoc.has(s.id)).map((s) => ({ id: s.id, khoaTruongId: classKhoa.get(s.classId ?? 0)?.truongId ?? 0, data: s.data }))) : new Map<number, Date>();
    const payBy = new Map(pay.map((p) => [p.studentId, p]));
    const zaloBy = new Map<number, string>(); for (const z of zalo) if (!zaloBy.has(z.studentId)) zaloBy.set(z.studentId, z.userId);
    const hist = new Map<number, JobHistory>(), hoacSent = new Map<number, Map<string, { count: number; lastOk: string }>>();   // hoacSent: các lần đã gửi tin hai lựa chọn theo từng tình trạng
    for (const j of okJobs) {
      const h = hist.get(j.studentId) ?? {}; const k = j.kind as StudentJobKind, d = this.vnDate(j.sentAt), cur = h[k];
      h[k] = { count: (cur?.count ?? 0) + 1, lastOk: cur && cur.lastOk > d ? cur.lastOk : d }; hist.set(j.studentId, h);
      const hm = /^moi_san_tho_hoac_dat:[^:]+:(\d+-[01])-\d+$/.exec(j.jobCode); if (hm) { const m = hoacSent.get(j.studentId) ?? new Map(), c = m.get(hm[1]); m.set(hm[1], { count: (c?.count ?? 0) + 1, lastOk: c && c.lastOk > d ? c.lastOk : d }); hoacSent.set(j.studentId, m); }
    }
    // Học viên đã có buổi sân thô đã diễn ra (kể cả không có lịch lý thuyết trong hệ thống): chỉ những người này mới cần xét "đủ sân thô → hỏi treo giờ".
    const sanThoRows = await this.prisma.session.findMany({ where: { type: 'Thực hành', category: 'san_tho' }, select: { date: true, studentId: true, participants: { where: { kind: 'participant' }, select: { studentId: true } } } });
    const hasSanTho = new Set<number>(), anySanTho = new Set<number>();   // đã có buổi diễn ra / có buổi bất kỳ (kể cả sắp tới)
    for (const r of sanThoRows) { const past = dbToDate(r.date) <= ngay; for (const id of [...(r.studentId ? [r.studentId] : []), ...r.participants.map((p) => p.studentId)]) { anySanTho.add(id); if (past) hasSanTho.add(id); } }
    const viec: any[] = [];
    // Chọn lịch theo tuần: loại mời đang bật thì bỏ giới hạn TỔNG số lần mời (dừng theo số tuần liên tiếp không chọn, xét ở weekGate)
    const tuanOn: Record<string, boolean> = { moi_san_tho: !!(await this.sanTho.windowOf('san_tho', ngay)).week, moi_dat: !!(await this.sanTho.windowOf('duong_truong', ngay)).week };
    const dueW = (h: JobHistory, k: 'moi_san_tho' | 'moi_dat') => (tuanOn[k] ? !h[k] || daysBetween(h[k]!.lastOk, ngay) >= rules.remindEveryDays : due(h, k, ngay, rules) > 0);
    // Khóa đã đặt ngày bắt đầu chạy DAT: chưa tới ngày đó thì chưa mời DAT (vẫn phải đủ các điều kiện khác như trước).
    const datChuaToi = (st: { classId: number | null }) => { const d = classKhoa.get(st.classId ?? 0)?.datTu; return !!d && ngay < d; };
    const evalStudent = async (st: (typeof students)[number]) => {
      const het = !!tuy.giai;   // giải thích: tra cứu đủ mọi mục
      const d = dataOf(st), th = d.theory as { mode?: string; startDate?: string; endDate?: string } | undefined, p = payBy.get(st.id);
      const paid = paidAmount(d.openingPaid, Number(p?._sum.amount ?? 0), p?._count._all ?? 0, d.paidLegacy);
      const facts: StudentFacts = {
        paidFirst: Number(st.tuitionTotal) > 0 && firstInstallmentPaid(Number(st.tuitionTotal), paid, Array.isArray(st.feeSchedule) ? (st.feeSchedule as any) : []),
        theoryEligible: cfg.enabled && theoryLicenseOk(cfg, st.licenseClass) && !classKhoa.get(st.classId ?? 0)?.ltOnline, hasTheory: !!th?.mode || lt.has(st.id), hasChoice: !!(d.theoryChoice as any)?.mode,
        theoryStart: th?.startDate && isDate(th.startDate) ? th.startDate : null, theoryLast: lt.get(st.id)?.cuoi ?? ltLop.get(st.classId ?? 0) ?? null, sanTho: null, sanThoDone: false, sanThoDoneDate: null, treoGioDone: null, treoGioReported: !!(d.treoGio as any)?.trang_thai,
        sanThoTu: cfg.earlyAfterDays > 0 ? sanThoMoTu(cfg, th) : null,   // cùng ngày với lúc link mở (đổi lịch lý thuyết thì dời theo)
        sanThoRegistered: anySanTho.has(st.id) && (d.sanTho as any)?.want !== 'no',
      };
      // Chỉ tra cứu tiến độ thực hành (nặng) khi có khả năng đến hạn nhắc: đã có lịch lý thuyết, đủ ngày và chưa vừa nhắc/đủ số lần.
      let link: Awaited<ReturnType<SanThoPublicService['linkForN8n']>> | null = null, datStats: Record<string, number> | null = null;
      const hh = hist.get(st.id) ?? {};
      const toiMoiSanTho = !!facts.theoryStart && ngay >= (facts.sanThoTu ?? addDays(facts.theoryStart, rules.sanThoAfterTheoryDays));
      const mayInvite = het || (bat('moi_san_tho') && toiMoiSanTho && dueW(hh, 'moi_san_tho'));
      const mayAskTreo = het || bat('hoi_treo_gio') && due(hh, 'hoi_treo_gio', ngay, rules) > 0 && (facts.theoryLast ? denLucHoiTreoGio(facts, ngay, rules) : hasSanTho.has(st.id) || denLucHoiTreoGio(facts, ngay, rules));   // có lịch lý thuyết: hỏi khi xong buổi cuối; không có lịch: theo sân thô / buổi lý thuyết đầu
      const mayDat = het || bat('moi_dat') && Number(st.onlineHours) > 0 && dueW(hh, 'moi_dat');   // đã có giờ học online mới có thể đã treo giờ xong
      // Việc mới (mặc định tắt): chỉ tra cứu khi đã bật và đến hạn nhắc.
      if (het || (bat('bo_sung_ho_so') && due(hh, 'bo_sung_ho_so', ngay, rules) > 0)) facts.boSung = await this.extra.boSung(st.id);
      if (het || (bat('kham_suc_khoe_het_han') && due(hh, 'kham_suc_khoe_het_han', ngay, rules) > 0)) facts.khamHan = this.extra.khamHan(st, ngay, rules.docWarnDays);
      const tkd = (d.tkTreoGio ?? {}) as { trang_thai?: string; at?: string }, tkState = ['da_co', 'chua_co', 'da_cap'].includes(String(tkd.trang_thai)) ? String(tkd.trang_thai) : '';
      const ans = tkState === 'chua_co' && tkd.at && !Number.isNaN(new Date(tkd.at).getTime()) ? new Date(tkd.at) : null, sentTk = tkSent.get(st.id) ?? [], cyc = ans ? sentTk.filter((x) => x > ans) : sentTk;
      const tkFacts = (done: boolean | null): TkFacts => ({ nhanLink: nhanLink.has(st.id) ? this.vnDate(nhanLink.get(st.id)!) : null, treoGioDone: done, state: tkState, answerDate: ans ? this.vnDate(ans) : null, cycle: { count: cyc.length, lastOk: cyc.length ? this.vnDate(new Date(Math.max(...cyc.map((x) => x.getTime())))) : null }, total: sentTk.length });
      const tkLink = tkLinkData(tk, schools, classKhoa.get(st.classId ?? 0)?.truongId ?? 0, d);
      const tkIn = tkOn && nhanLink.has(st.id) && (!tkOnly.length || tkOnly.includes(hvIdOf(st.id)));
      const mayAskTk = tkIn && dueTk(tkFacts(false), ngay, rules) > 0;   // chưa biết đã đủ giờ treo chưa: xét tạm "chưa đủ" để biết có đáng tra tiến độ không
      facts.tkChuaCo = tkState === 'chua_co';
      let datLink: Awaited<ReturnType<SanThoPublicService['linkForN8n']>> | null = null, tuanDat: TuanGate | null = null, tuanSt: TuanGate | null = null;
      // Đủ 4 buổi sân thô: một tin với hai lựa chọn (bật công tắc, hoặc hồ sơ thử). Ưu tiên hơn tin mời sân thô và tin mời DAT.
      const hoacBat = bat('moi_san_tho_hoac_dat') || thu.has(st.id), mayHoac = hoacBat && hasSanTho.has(st.id);
      let hoac: { daHoc: number; toiThieu: number; toiDa: number; du: Record<string, unknown>; cau: string; canNguoi?: boolean; lyDoDat: string; sanTho: boolean; dat: boolean } | null = null, hoacCau = '';
      if ((facts.hasTheory && mayInvite) || mayAskTreo || mayDat || mayAskTk || mayHoac) {
        const pr = await this.progress.forStudent(st.id);
        const rows = pr?.items.filter((x) => x.row.loai === 'san_tho') ?? [];
        facts.sanThoDone = rows.length > 0 && rows.every(duSanTho);   // xong sân thô = đủ số buổi bắt buộc (4)
        const treo = pr?.items.find((x) => x.row.loai === 'ly_thuyet_online'); facts.treoGioDone = treo ? treo.ok : null;
        if (mayAskTk) facts.tkLan = dueTk(tkFacts(facts.treoGioDone), ngay, rules);
        // Đủ 4 buổi, chưa hết 6, chưa chuyển DAT: xem đang mở lựa chọn nào
        const hai = facts.sanThoDone && rows[0].value + 1e-4 < sanThoToiDa(rows[0].row) ? await this.sanTho.haiLuaChon(st.id).catch(() => null) : null;
        const conChon = hai && !hai.chuyen && !hai.mien ? hai : null;
        if (facts.sanThoDone && !conChon) hoacCau = hai?.chuyen || (rows[0] && (await daChuyenDat(this.prisma, st.id, d))) ? 'Học viên đã chuyển sang học DAT.' : 'Đã học đủ số buổi sân thô tối đa, chỉ còn mời đăng ký DAT.';
        if (conChon) {
          try { link = await this.sanTho.linkForN8n(st.id); } catch { /* chưa cấu hình website */ }
          if (link && hoacBat) {
            const ma = `${Math.floor(conChon.daHoc + 1e-6)}-${conChon.dat.mo ? 1 : 0}`, cu = hoacSent.get(st.id)?.get(ma);
            const g = await this.weekGate(st.id, conChon.sanTho.mo || !conChon.dat.mo ? 'san_tho' : 'duong_truong', ngay, rules.maxReminders, true);
            const cach = cu ? daysBetween(cu.lastOk, ngay) : 0, thieuCach = !!cu && cach < rules.remindEveryDays, het5 = !!cu && (g.vi === 'dung_moi' || (!g.tuan && cu.count >= rules.maxReminders));
            const cau = link.da_xep > 0 ? 'Học viên đã có buổi sân thô sắp học. Hệ thống mời lại sau khi học xong buổi đó.'
              : !conChon.sanTho.mo && !conChon.dat.mo ? `Chưa mở đăng ký sân thô và DAT: ${conChon.dat.ly_do}`
              : het5 ? `Đã mời ${rules.maxReminders} lần liên tiếp mà học viên chưa chọn lịch. Hệ thống ngừng mời, nhân viên nên gọi học viên.`
              : thieuCach ? `Đã mời ngày ${dmy(cu!.lastOk)}. Hệ thống mời lại sau ${rules.remindEveryDays} ngày nếu học viên chưa chọn.`
              : cu && g.vi === 'cho_thu' ? `Hệ thống mời lại vào ${(g.ngayMoi ?? []).map((x) => TEN_THU[x]).join(', ')}.` : '';   // tình trạng mới (vừa học thêm buổi, vừa xác nhận 120 giờ): gửi ngay
            hoac = { daHoc: conChon.daHoc, toiThieu: conChon.toiThieu, toiDa: conChon.toiDa, du: g.du, cau, canNguoi: het5 && !!cau, lyDoDat: conChon.dat.mo ? '' : conChon.dat.ly_do, sanTho: conChon.sanTho.mo, dat: conChon.dat.mo };
            facts.hoacDat = { ma, moi: !cau, lan: (cu?.count ?? 0) + 1 };
            if (!cau || het) { if (conChon.dat.mo) { try { datLink = await this.sanTho.linkForN8n(st.id, 'duong_truong'); } catch { /* chưa cấu hình website */ } } datStats = this.datStats(pr!.items); }
          }
        }
        if (!hoac && facts.treoGioDone === true && (het || dueW(hh, 'moi_dat'))) {
          try { datLink = await this.sanTho.linkForN8n(st.id, 'duong_truong'); facts.dat = { open: datLink.state === 'open' }; } catch { /* chưa cấu hình website */ }
          if (facts.dat?.open) { tuanDat = await this.weekGate(st.id, 'duong_truong', ngay, rules.maxReminders); if (!tuanDat.ok) facts.dat = { open: false }; if (tuanDat.tuan) facts.moiTuan = { ...facts.moiTuan, moi_dat: true }; }
          if (datLink?.state === 'open') datStats = this.datStats(pr!.items);
        }
        if (facts.sanThoDone) {
          const last = await this.prisma.session.findFirst({ where: { type: 'Thực hành', category: 'san_tho', date: { lte: dateToDb(ngay) }, OR: [{ studentId: st.id }, { participants: { some: { studentId: st.id, kind: 'participant' } } }] }, orderBy: { date: 'desc' }, select: { date: true } });
          facts.sanThoDoneDate = last ? dbToDate(last.date) : null;
        }
        // Mời sân thô: chưa đủ 4 buổi; hoặc đủ 4 mà chưa mở DAT (khi tin hai lựa chọn chưa bật cho học viên này) thì mời học thêm tới 6
        if (!hoac && toiMoiSanTho && (!facts.sanThoDone || (conChon && !conChon.dat.mo))) {
          try { link ??= await this.sanTho.linkForN8n(st.id); if (facts.sanThoDone) link = { ...link, can: link.toi_da ?? link.can }; facts.sanTho = { open: link.state === 'open', daHoc: link.da_hoc, daXep: link.da_xep, can: link.can }; } catch { /* chưa cấu hình website: bỏ qua việc mời sân thô */ }
          if (facts.sanTho?.open) { tuanSt = await this.weekGate(st.id, 'san_tho', ngay, rules.maxReminders); if (!tuanSt.ok) facts.sanTho = { ...facts.sanTho, open: false }; if (tuanSt.tuan) facts.moiTuan = { ...facts.moiTuan, moi_san_tho: true }; }
        }
      }
      const skip = skipMap.get(st.id);
      if (tuy.giai) tuy.giai.set(st.id, {
        preStudy: preStudy(st), facts: { ...facts }, hist: hh, tuan: { moi_san_tho: tuanSt, moi_dat: tuanDat }, boQua: [...(skip ?? [])], hocPhi: Number(st.tuitionTotal) > 0, ltKhoa: classKhoa.get(st.classId ?? 0)?.ltOnline ?? '', datTu: datChuaToi(st) ? classKhoa.get(st.classId ?? 0)?.datTu ?? '' : '',
        link: { moi_san_tho: link ? { open: link.state === 'open', cau: link.message } : null, moi_dat: datLink ? { open: datLink.state === 'open', cau: datLink.message } : null },
        hoacDat: hoac ? { cau: hoac.cau, canNguoi: hoac.canNguoi } : null, hoacDatBat: hoacBat, hoacDatCau: hoacCau,
      });
      if (skip?.has('hoi_tk_treo_gio') || preStudy(st)) facts.tkLan = 0;
      const job = pickStudentJob(facts, ngay, hh, rules, (k) => (k === 'moi_san_tho_hoac_dat' ? hoacBat : bat(k)) && !skip?.has(k) && (!preStudy(st) || k === 'moi_ly_thuyet') && !(k === 'moi_dat' && datChuaToi(st)));
      if (!job) return null;
      const hv = hvIdOf(st.id);
      const row: any = { ma_viec: `${job.loai}:${hv}:${job.loai === 'moi_san_tho_hoac_dat' ? facts.hoacDat!.ma + '-' : ''}${job.lan}`, loai: job.loai, doi_tuong: 'hoc_vien', hv_id: hv, ho_ten: st.fullName, sdt: st.phone ?? '', zalo_id: zaloBy.get(st.id) ?? '', hang: hangOf(st), lan: job.lan, du_lieu: {} };
      if (job.loai === 'moi_san_tho' && link) row.du_lieu = { da_hoc: link.da_hoc, da_xep: link.da_xep, can: link.can, toi_thieu: link.toi_thieu, toi_da: link.toi_da, link: link.url, han_link: link.han, ...(tuanSt?.du ?? {}) };
      if (job.loai === 'moi_san_tho_hoac_dat' && hoac && link) {
        const mo = [hoac.sanTho ? link : null, hoac.dat ? datLink : null].filter((x): x is NonNullable<typeof link> => !!x?.url), t = /[?&]t=([^&]+)/.exec(mo[0]?.url ?? '')?.[1] ?? '';
        row.du_lieu = { da_hoc_san_tho: hoac.daHoc, buoi_tiep: Math.floor(hoac.daHoc + 1e-6) + 1, toi_thieu_san_tho: hoac.toiThieu, toi_da_san_tho: hoac.toiDa, link_san_tho: hoac.sanTho ? link.url : '', link_dat: hoac.dat ? datLink?.url ?? '' : '', ly_do_chua_dat: hoac.lyDoDat, ...(datStats ?? {}), han_link: mo.map((x) => x.han).sort()[0] ?? '', link_chon_tiep: this.sanTho.linkChonTiep(t), ...hoac.du };
      }
      if (job.loai === 'hoi_treo_gio') row.du_lieu = { ngay_xong_san_tho: facts.sanThoDoneDate, ngay_ly_thuyet_dau: facts.theoryStart, ngay_ly_thuyet_cuoi: facts.theoryLast ?? null, hoc_san_tho: facts.sanThoRegistered !== false };
      if (job.loai === 'bo_sung_ho_so') row.du_lieu = { giay_to_thieu: facts.boSung ?? [] };
      if (job.loai === 'kham_suc_khoe_het_han') row.du_lieu = { han: facts.khamHan };
      if (job.loai === TK_JOB) row.du_lieu = { ...tkLink, ten_dang_nhap: tk.cheTenDangNhap ? cccdCuoi(st.cccd) : st.cccd ?? '', tai_khoan: taiKhoanCccd(st.cccd), cccd_4_so_cuoi: cccdCuoi(st.cccd), mat_khau: tk.matKhau, tra_loi_truoc: tkState === 'chua_co' ? 'chua_co' : '' };
      if (job.loai === 'moi_dat' && datLink) row.du_lieu = { ...(datStats ?? {}), link: datLink.url, han_link: datLink.han, ...(tuanDat?.du ?? {}) };
      return row;
    };
    // Chạy song song từng nhóm nhỏ cho nhanh (mỗi học viên vài truy vấn); giữ nguyên thứ tự kết quả.
    const xet = students.filter((s) => duoc.has(s.id));
    for (let i = 0; i < xet.length; i += 8) for (const r of await Promise.all(xet.slice(i, i + 8).map(evalStudent))) if (r) viec.push(r);
    // Giấy tờ sắp hết hạn: nhắn nhóm quản lý một lần cho mỗi (học viên, ngày hết hạn). Nguồn như bộ quét hạn giấy tờ của hệ thống: ngày hạn giấy khám sức khỏe trong hồ sơ (gks_han) và tệp giấy tờ đã nộp.
    const docs = await this.prisma.document.findMany({ where: { ownerType: 'student', status: 'valid', expiryDate: { gte: dateToDb(ngay), lte: dateToDb(addDays(ngay, rules.docWarnDays)) } }, select: { ownerId: true, documentType: true, expiryDate: true }, orderBy: [{ expiryDate: 'asc' }, { id: 'asc' }] });
    const byStudent = new Map(students.filter((s) => !preStudy(s)).map((s) => [s.id, s]));
    const grouped = new Map<string, { st: (typeof students)[number]; han: string; names: string[] }>();
    const add = (st: (typeof students)[number], han: string, name: string) => {
      if (!isDate(han) || han < ngay || han > addDays(ngay, rules.docWarnDays)) return;
      const key = `${st.id}:${han}`, g = grouped.get(key) ?? { st, han, names: [] };
      if (!g.names.includes(name)) g.names.push(name);
      grouped.set(key, g);
    };
    for (const x of docs) { const st = byStudent.get(x.ownerId); if (st && x.expiryDate) add(st, dbToDate(x.expiryDate), x.documentType); }
    for (const st of students) { if (preStudy(st)) continue; const gks = String(dataOf(st).gks_han ?? ''); if (gks) add(st, gks, 'Giấy khám sức khỏe'); }
    const codeOf = (g: { st: { id: number }; han: string }) => `het_han_giay_to:${hvIdOf(g.st.id)}:${g.han}`;
    const sent = grouped.size ? new Set((await this.prisma.n8nJob.findMany({ where: { ok: true, kind: 'het_han_giay_to', jobCode: { in: [...grouped.values()].map(codeOf) } }, select: { jobCode: true } })).map((j) => j.jobCode)) : new Set<string>();
    for (const g of bat('het_han_giay_to') ? grouped.values() : []) {
      if (sent.has(codeOf(g))) continue;
      viec.push({ ma_viec: codeOf(g), loai: 'het_han_giay_to', doi_tuong: 'nhom', hv_id: hvIdOf(g.st.id), ho_ten: g.st.fullName, sdt: g.st.phone ?? '', du_lieu: { giay_to: g.names.join(', '), han: g.han } });
    }
    const since = (k: string) => (rules.batTu[k] ? Date.parse(rules.batTu[k]) : 0);
    if (bat('thong_bao')) viec.push(...(await this.noticeJobs(byStudent, zaloBy, hangOf, rules.noticeMaxAgeHours, since('thong_bao'), bat('xac_nhan_lich'), ghi)));
    if (bat('xac_nhan_lich')) viec.push(...(await this.xacNhan.api1Jobs(zaloBy, since('xac_nhan_lich'))));
    if (bat('canh_bao_tien_do') && !tuy.chi) viec.push(...(await this.progressStaffJobs(rules.noticeMaxAgeHours, since('canh_bao_tien_do'))));
    if (bat(SAN_THO_DD_JOB) && !tuy.chi) { const x = await this.sanThoChuaDiemDanh(ngay); if (x) viec.push(x); }
    if (bat(THONG_BAO_KHOA_JOB)) viec.push(...(await this.khoa.jobs(zaloBy)));   // tin khai giảng khóa (nhân viên bấm gửi ở trang Lớp học)
    const chao = await this.xacNhan.chaoPlan(xet, rules, zaloBy, hangOf, (s) => ({ ten: classRows.find((c) => c.id === s.classId)?.name ?? '', ltOnline: classKhoa.get(s.classId ?? 0)?.ltOnline ?? '' }), { ngay, ghi, lt });
    if (bat(HO_SO_MOI_JOB)) viec.push(...chao.jobs);   // tin chào hồ sơ mới: webhook không gửi được, hoặc hồ sơ chưa từng có dòng gửi
    if (bat(GHEP_RUOC_JOB)) viec.push(...(await this.xacNhan.api1GhepRuocJobs(zaloBy, since(GHEP_RUOC_JOB))));   // tin W1 ghép rước DAT gửi webhook không được
    if (bat(CHO_GHEP_RUOC_JOB) && !tuy.chi) { const x = await overdueRideJob(this.prisma, this.settings, await this.testEnv.get(), ngay); if (x) viec.push(x); }
    if (bat('bo_sung_ho_so')) viec.push(...(await this.extra.boSungChuaHoc(ngay, rules, zaloBy)));
    viec.push(...(await this.extra.reportJobs(ngay, rules, bat, zaloBy)));
    if (tuy.chi) { const chi = new Set(tuy.chi); for (let i = viec.length - 1; i >= 0; i--) if (viec[i].doi_tuong !== 'hoc_vien' || !chi.has(viec[i].hv_id ? parseHvId(viec[i].hv_id) : 0)) viec.splice(i, 1); }
    // Tin gửi học viên từ mọi nguồn (hàng đợi, báo thi, khai giảng, tin gửi ngay chưa tới…): bỏ hạng A, A1 và người ngoài phạm vi gửi. Việc nhóm nhân viên giữ nguyên.
    const gui = await this.testEnv.duocGui(viec.filter((v) => v.doi_tuong === 'hoc_vien' && v.hv_id).map((v) => parseHvId(v.hv_id)), preview);
    for (let i = viec.length - 1; i >= 0; i--) if (viec[i].doi_tuong === 'hoc_vien' && viec[i].hv_id && !gui.has(parseHvId(viec[i].hv_id))) viec.splice(i, 1);
    // Học viên chưa được chào: giữ lại mọi việc khác (trừ tin chào, xác nhận lịch, ghép rước), tối đa chaoGiuNgay ngày
    let giu: any[] = [];
    if (chao.held.size) for (let i = viec.length - 1; i >= 0; i--) { const v = viec[i]; if (v.doi_tuong === 'hoc_vien' && !['ho_so_moi', 'xac_nhan_lich', 'ghep_ruoc'].includes(v.loai) && chao.held.has(v.hv_id ? parseHvId(v.hv_id) : 0)) giu.unshift(...viec.splice(i, 1)); }
    for (const v of [...viec, ...giu]) { const n = v.hv_id ? parseHvId(v.hv_id) : 0; v.ho_so_thu = !!n && thu.has(n); v.kenh_gui = kenhOf(v, rules); }   // hồ sơ thử (không thêm gì cho việc nhóm không gắn học viên)
    // Môi trường thử đang bật: chỉ trả việc của hồ sơ thử (n8n không thể nhắn học viên khác); việc nhóm nhân viên chỉ khi là tin "(THỬ)".
    const env = await this.testEnv.get(), skipped = await this.boQuaCodes([...viec, ...giu].map((v) => v.ma_viec), rules.boQuaNgay);
    giu = giu.filter((v) => !skipped.has(v.ma_viec));
    for (let i = viec.length - 1; i >= 0; i--) if (skipped.has(viec[i].ma_viec)) viec.splice(i, 1);   // n8n đã báo bỏ qua: không trả lại trong boQuaNgay ngày
    if (ghi) this.duLieuViec = new Map(viec.filter((v) => v.doi_tuong === 'hoc_vien').map((v) => [v.ma_viec, v.du_lieu]));
    return { ngay, che_do_thu: env.enabled, gui_tu_ngay: rules.chiGuiTuNgay || null, loai_tat: Object.keys(rules.loaiBat).filter((k) => rules.loaiBat[k] === false), viec: env.enabled && !preview ? viec.filter((v) => (v.hv_id ? testAllowsHv(env, v.hv_id) : testAllowsGroupText(env, JSON.stringify(v.du_lieu ?? {})))) : viec, ...(preview ? { giu, giu_ngay: rules.xacNhanLich.chaoGiuNgay } : {}) };
  }

  /** API 6: các buổi học của một ngày (mặc định ngày mai) để n8n nhắc học viên: lý thuyết online / trực tiếp, sân thô, DAT. Buổi đã báo gửi thành công thì không trả lại. */
  async buoiHoc(ngayIn: unknown, preview = false) {
    const today = nowVN().date, ngay = ngayIn === undefined || ngayIn === '' ? addDays(today, (await this.jobs.scheduleConfig()).classReminder.daysBefore) : String(ngayIn);
    if (!isDate(ngay)) throw err(400, 'du_lieu_sai', 'ngay phải có dạng YYYY-MM-DD.');
    const rl = await this.rules(), loaiBat = rl.loaiBat, thu = await this.extra.thuIds();
    if (loaiBat.nhac_buoi_hoc === false) return { ngay, che_do_thu: (await this.testEnv.get()).enabled, gui_tu_ngay: rl.chiGuiTuNgay || null, kenh_gui: rl.kenhGui.nhac_buoi_hoc, buoi: [] as any[] };
    const sessions = await this.prisma.session.findMany({ where: { date: dateToDb(ngay), type: { in: ['Lý thuyết', 'Thực hành', 'Mô phỏng', 'Thi'] } }, include: { class: { select: { name: true, location: true } }, teacher: { select: { fullName: true, phone: true } }, vehicle: { select: { plateNumber: true } }, pickups: { select: { studentId: true, address: true } } }, orderBy: [{ startTime: 'asc' }, { id: 'asc' }] });
    const tinhAll = await pickupRideInfos(this.prisma, { sourceId: { in: sessions.map((s) => s.id) }, kind: { in: ['san_tho', 'cam_ung'] } });
    const tinhBy = new Map(tinhAll.filter((x) => x.chieu === 'di').map((x) => [`${x.sourceId}:${x.studentId}`, x])), veBy = new Map(tinhAll.filter((x) => x.chieu === 've').map((x) => [`${x.sourceId}:${x.studentId}`, x]));
    const leBy = await lessonEndsOf(this.prisma, sessions.filter((s) => s.category === 'duong_truong'));   // buổi DAT có rước: học viên DAT học tới giờ học thật   // rước học viên văn phòng tỉnh đi học sân thô / cảm ứng
    const ruocBy = await ridesForSessions(this.prisma, sessions.filter((s) => s.category === 'duong_truong').map((s) => s.id), normalizeGhepRuoc(await this.settings.get(GHEP_RUOC_KEY, null)).diemDenMacDinh);   // ghép rước DAT đã xếp
    const cfg = await this.theory.config(), when = ngay === today ? 'hôm nay' : ngay === addDays(today, 1) ? 'ngày mai' : 'ngày ' + ngay.split('-').reverse().join('/');
    const mem = new Map<number, number[]>(); for (const s of sessions) mem.set(s.id, ((await this.attendance.membersOf(s.id)) as { id: number }[]).map((m) => m.id));
    const sids = [...new Set([...mem.values()].flat())];
    const students = new Map((sids.length ? await this.prisma.student.findMany({ where: { id: { in: sids }, status: { in: [...ACTIVE_FOR_TRAINING, ...PRE_STUDY] } }, select: { id: true, fullName: true, phone: true, licenseClass: true, classId: true, courseId: true, homeProvince: true, address: true, province: true, data: true } }) : []).map((x) => [x.id, x])), rcfg = await ruocCfg(this.prisma);
    const zalo = new Map<number, string>(); for (const z of sids.length ? await this.prisma.zaloContact.findMany({ where: { studentId: { in: sids }, following: true }, orderBy: [{ lastInteractAt: 'desc' }, { id: 'desc' }], select: { studentId: true, userId: true } }) : []) if (!zalo.has(z.studentId)) zalo.set(z.studentId, z.userId);
    const courseTitle = new Map((await this.prisma.course.findMany({ select: { id: true, title: true } })).map((c) => [c.id, c.title]));
    const classCourse = new Map((await this.prisma.class.findMany({ where: { id: { in: [...new Set([...students.values()].map((x) => x.classId).filter((x): x is number => !!x))] } }, select: { id: true, courseId: true } })).map((c) => [c.id, c.courseId]));
    const rows: any[] = [], nhac = await this.extra.daNhacQuaApp(sessions.map((s) => s.id));
    for (const s of sessions) {
      const sd: any = dataOf(s), online = String(sd.mode ?? '') === 'online', loai = buoiLoai(s, online);
      if (!loai || loaiBat[loai === 'lt_online' || loai === 'lt_truc_tiep' ? 'buoi_ly_thuyet' : 'buoi_' + loai] === false) continue;   // công tắc từng loại buổi
      const theory = loai === 'lt_online' || loai === 'lt_truc_tiep';
      for (const id of mem.get(s.id) ?? []) {
        const st = students.get(id); if (!st) continue;
        const hv = hvIdOf(id), pick = s.pickups.find((p) => p.studentId === id)?.address;
        const diaDiem = loai === 'lt_online' ? '' : loai === 'dat' ? String(pick || s.location || s.class?.location || '') : String(s.location || (theory ? cfg.offline.place : '') || s.class?.location || '');
        const le = loai === 'dat' ? leBy.get(s.id) : undefined;
        const du = { ngay, loai, bat_dau: s.startTime, ket_thuc: le?.ket_thuc ?? s.endTime, dia_diem: diaDiem, link_hoc: loai === 'lt_online' ? String(sd.joinUrl || cfg.online.joinUrl || '') : '', giao_vien: s.teacher?.fullName ?? '', xe: s.vehicle?.plateNumber ?? '', link_xac_nhan: theory ? await this.theory.confirmUrl(id).catch(() => '') : '' };
        const ruoc = loai === 'dat' ? ruocBy.get(`${s.id}:${id}`) : undefined, sdtGv = loai === 'dat' ? s.teacher?.phone ?? '' : undefined, rt = loai === 'san_tho' || loai === 'cam_ung' ? tinhBy.get(`${s.id}:${id}`) : undefined;
        const tinRuoc = ruoc ? `\nĐón lúc ${ruoc.gio_don}${ruoc.diem_don ? ` tại ${ruoc.diem_don.ten}${ruoc.diem_don.dia_chi ? ' (' + ruoc.diem_don.dia_chi + ')' : ''}` : ''}${sdtGv ? `. Thầy ${du.giao_vien}: ${sdtGv}` : ''}` : '';
        rows.push({ ma_buoi: buoiCode(loai, hv, ngay, s.startTime), hv_id: hv, ho_ten: st.fullName, sdt: st.phone ?? '', zalo_id: zalo.get(id) ?? '', hang: hangLabel(st.licenseClass, courseTitle.get(st.courseId ?? classCourse.get(st.classId ?? 0) ?? 0)), loai, bat_dau: du.bat_dau, ket_thuc: du.ket_thuc, dia_diem: du.dia_diem, link_hoc: du.link_hoc, giao_vien: du.giao_vien, xe: du.xe, link_xac_nhan: du.link_xac_nhan, tin_nhan: buoiText(st.fullName, when, du) + tinRuoc + (rt ? `\n${pickupLine(rt)}` : ''), da_nhac_qua_app: !!nhac.get(s.id)?.has(id), ho_so_thu: thu.has(id), ...noiOChoN8n(st, rcfg), ...(loai === 'dat' ? { diem_den: s.destination || rcfg.diemDenMacDinh } : {}), ...(sdtGv !== undefined ? { sdt_giao_vien: sdtGv } : {}), ...(ruoc ? { ruoc: { kieu: 'ghep_ruoc_dat', gio_don: ruoc.gio_don, diem_don: ruoc.diem_don, sdt_giao_vien: sdtGv, ma_ghep: ruoc.ma_ghep } } : rt ? { ruoc: pickupRuocOut(rt) } : {}), ...(le ? { ket_thuc_thay: le.ket_thuc_thay, phut_ruoc: le.phut_ruoc } : {}), ...((loai === 'san_tho' || loai === 'cam_ung') && veBy.get(`${s.id}:${id}`) ? { ruoc_ve: pickupRuocOut(veBy.get(`${s.id}:${id}`)!) } : {}) });
      }
    }
    if (loaiBat.buoi_thi !== false) {   // buổi thi (đợt sát hạch / thi tốt nghiệp): lấy từ đợt thi
      const ex = await this.extra.examRows(ngay), exIds = [...new Set(ex.map((e) => e.studentId))];
      const thiBy = new Map((ex.length ? await pickupRideInfos(this.prisma, { kind: 'thi', sourceId: { in: [...new Set(ex.map((e) => e.examId))] } }) : []).map((x) => [`${x.sourceId}:${x.studentId}`, x]));
      const exStudents = new Map((exIds.length ? await this.prisma.student.findMany({ where: { id: { in: exIds }, status: { in: ACTIVE_FOR_TRAINING } }, select: { id: true, fullName: true, phone: true, licenseClass: true, courseId: true, homeProvince: true, address: true, province: true, data: true } }) : []).map((x) => [x.id, x]));
      const exZalo = new Map<number, string>(); for (const z of exIds.length ? await this.prisma.zaloContact.findMany({ where: { studentId: { in: exIds }, following: true }, orderBy: [{ lastInteractAt: 'desc' }, { id: 'desc' }], select: { studentId: true, userId: true } }) : []) if (!exZalo.has(z.studentId)) exZalo.set(z.studentId, z.userId);
      for (const e of ex) {
        const st = exStudents.get(e.studentId); if (!st) continue;
        const hv = hvIdOf(st.id), du = { ngay, loai: 'thi' as const, bat_dau: e.gio, ket_thuc: '', dia_diem: e.diaDiem, giao_vien: '', xe: '', link_hoc: '' };
        rows.push({ ma_buoi: buoiCode('thi', hv, ngay, e.gio || '00:00'), hv_id: hv, ho_ten: st.fullName, sdt: st.phone ?? '', zalo_id: exZalo.get(st.id) ?? '', hang: hangLabel(st.licenseClass, courseTitle.get(st.courseId ?? 0)), loai: 'thi', loai_thi: e.loaiThi, bat_dau: e.gio, ket_thuc: '', dia_diem: e.diaDiem, link_hoc: '', giao_vien: '', xe: '', link_xac_nhan: '', giay_to_mang_theo: e.giayTo, tin_nhan: buoiText(st.fullName, when, du) + (e.giayTo.length ? `\nGiấy tờ mang theo: ${e.giayTo.join(', ')}` : '') + (thiBy.get(`${e.examId}:${st.id}`) ? `\n${pickupLine(thiBy.get(`${e.examId}:${st.id}`)!)}` : ''), da_nhac_qua_app: false, ho_so_thu: thu.has(st.id), ...noiOChoN8n(st, rcfg), ...(thiBy.get(`${e.examId}:${st.id}`) ? { ruoc: pickupRuocOut(thiBy.get(`${e.examId}:${st.id}`)!) } : {}) });
      }
    }
    if (loaiBat.ghep_ruoc === true) rows.push(...(await this.donRuocRows(ngay, when, thu)), ...(await this.traRuocRows(ngay, when, thu)));   // chặng về: dòng tra_ruoc   // ngày đón khác ngày học: nhắc riêng ngày đón (chỉ khi bật loại tin ghép rước)
    const skippedB = await this.boQuaCodes(rows.map((r) => r.ma_buoi), rl.boQuaNgay);
    const sent = rows.length ? new Set([...(await this.prisma.n8nJob.findMany({ where: { ok: true, jobCode: { in: rows.map((r) => r.ma_buoi) } }, select: { jobCode: true } })).map((j) => j.jobCode), ...skippedB]) : new Set<string>();
    const env = await this.testEnv.get(), gui = await this.testEnv.duocGui(rows.map((r) => parseHvId(r.hv_id)), preview);   // bỏ hạng A, A1 và người ngoài phạm vi gửi
    return { ngay, che_do_thu: env.enabled, gui_tu_ngay: rl.chiGuiTuNgay || null, kenh_gui: rl.kenhGui.nhac_buoi_hoc, buoi: rows.filter((r) => !sent.has(r.ma_buoi) && gui.has(parseHvId(r.hv_id))) };
  }

  /**
   * Việc nhắn NHÓM nhân viên về học viên chậm tiến độ (khi quản trị chọn báo nhân viên qua Zalo ở CMS). Lấy từ tin gộp đã gửi người phụ trách
   * (tin quá `maxAge` giờ không đưa cho n8n). 'tung_nguoi': mỗi người phụ trách một việc; 'tong': một việc mỗi ngày gộp mọi người. Báo đã gửi qua API 2 thì không trả lại.
   */
  /**
   * Việc nhắn NHÓM nhân viên (một việc mỗi ngày): buổi sân thô 7 ngày gần nhất đã qua giờ kết thúc mà còn học viên chưa được điểm danh.
   * Chỉ có khi bật "Sân thô cần điểm danh" (khi tắt, buổi đã qua tự tính là đã học nên không cần nhắc). Báo đã gửi qua API 2 thì không trả lại.
   */
  /**
   * Chọn lịch theo tuần (nếu bật cho loại này): chỉ mời vào các thứ đã cài và khi khoảng tuần được chọn còn chỗ.
   * du: trường thêm vào du_lieu (tuan_tu, tuan_den, so_buoi_toi_da_tuan); rỗng khi không bật.
   */
  private async weekGate(studentId: number, cat: string, ngay: string, maxReminders = 3, nhacLai = false): Promise<TuanGate> {
    const win = await this.sanTho.windowOf(cat, ngay);
    if (!win.week) return { ok: true, du: {}, tuan: false };
    const du = { tuan_tu: win.from, tuan_den: win.until, so_buoi_toi_da_tuan: win.week.soBuoi };
    const { streak, total } = await inviteStreak(this.prisma, studentId, cat);
    if (streak >= maxReminders) return { ok: false, du, tuan: true, vi: 'dung_moi' };   // mời liên tiếp đủ số lần mà không chọn: dừng (cảnh báo tiến độ báo nhân viên)
    const first = !nhacLai && win.week.moiDauNgay && total === 0;   // lần mời đầu gửi ngay khi đủ điều kiện, không chờ thứ đã tick
    if (!first && !win.week.ngayMoi.includes(isoDow(ngay))) return { ok: false, du, tuan: true, vi: 'cho_thu', ngayMoi: win.week.ngayMoi };
    const con = (await this.sanTho.weekRoom(studentId, cat, win.week, win.from, win.until)) > 0;
    return { ok: con, du, tuan: true, ...(con ? {} : { vi: 'du_tuan' as const }) };
  }

  private async sanThoChuaDiemDanh(ngay: string): Promise<any | null> {
    if (!(await this.progress.sanThoCanDiemDanh())) return null;
    const now = nowVN(), env = await this.testEnv.get(), from = addDays(ngay, -7);
    const rows = await this.prisma.session.findMany({ where: { type: 'Thực hành', category: 'san_tho', date: { gte: dateToDb(from), lte: dateToDb(ngay) } }, orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
      include: { teacher: { select: { fullName: true } }, participants: { where: { kind: 'participant' }, select: { studentId: true } }, attendance: { select: { studentId: true } } } });
    const ended = (d: string, end: string) => d < ngay || (d === ngay && (ngay < now.date || (ngay === now.date && toMinutes(end) <= now.minutes)));
    const cac: { ngay: string; bat_dau: string; ket_thuc: string; giao_vien: string; hoc_vien: string[] }[] = [];
    for (const s of rows) {
      const d = dbToDate(s.date); if (!ended(d, s.endTime)) continue;
      const done = new Set(s.attendance.map((x) => x.studentId)), ids = [...new Set([...(s.studentId ? [s.studentId] : []), ...s.participants.map((p) => p.studentId)])].filter((id) => !done.has(id) && testAllowsHv(env, hvIdOf(id)));
      if (!ids.length) continue;
      const sts = await this.prisma.student.findMany({ where: { id: { in: ids } }, select: { fullName: true, profileCode: true } });
      cac.push({ ngay: d, bat_dau: s.startTime, ket_thuc: s.endTime, giao_vien: s.teacher?.fullName ?? '', hoc_vien: sts.map((x) => `${x.fullName}${x.profileCode ? ' (' + x.profileCode + ')' : ''}`) });
    }
    if (!cac.length) return null;
    const code = `${SAN_THO_DD_JOB}:all:${ngay.replace(/-/g, '')}`;
    if (await this.prisma.n8nJob.findFirst({ where: { jobCode: code, ok: true }, select: { id: true } })) return null;
    const dmy = (x: string) => x.split('-').reverse().join('/');
    const tin = [`${env.enabled ? '(THỬ) ' : ''}Buổi sân thô đã qua nhưng CHƯA điểm danh (${cac.length} buổi). Nhờ thầy/văn phòng điểm danh để tiến độ học viên được tính:`,
      ...cac.map((b) => `• ${dmy(b.ngay)} ${b.bat_dau}–${b.ket_thuc}${b.giao_vien ? ' · ' + b.giao_vien : ''}: ${b.hoc_vien.join(', ')}`)].join('\n');
    return { ma_viec: code, loai: SAN_THO_DD_JOB, doi_tuong: 'nhom', hv_id: '', ho_ten: 'Nhóm nhân viên', sdt: '', du_lieu: { so_buoi: cac.length, tin_nhan: tin, cac_buoi: cac } };
  }

  private async progressStaffJobs(maxAge: number, since = 0): Promise<any[]> {
    const pa = (await this.jobs.scheduleConfig()).progressAlert, mode = pa.zaloNhanVien;
    if (mode === 'tat') return [];
    const rows = await this.prisma.notification.findMany({ where: { notificationType: 'progress_alert', recipientRole: { in: ['sap_lich', 'admin'] }, createdAt: { gte: new Date(Math.max(Date.now() - maxAge * 3600e3, since)) } }, orderBy: { id: 'asc' } });
    if (!rows.length) return [];
    const names = new Map((await this.prisma.staff.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.recipientId))] } }, select: { id: true, fullName: true } })).map((x) => [x.id, x.fullName]));
    const item = (r: (typeof rows)[number]) => ({ r, owner: r.recipientRole === 'admin' || !r.recipientId ? 'Quản trị' : names.get(r.recipientId) ?? 'Người phụ trách', key: r.recipientRole === 'admin' || !r.recipientId ? 'ad' : 'nv' + r.recipientId.toString(36) });
    const jobs: { code: string; ho_ten: string; text: string; so: number; ds: { nguoi_phu_trach: string; tieu_de: string; noi_dung: string }[] }[] = [];
    const items = rows.map(item), count = (t: string) => Number(/\((\d+)\)\s*$/.exec(t)?.[1]) || 0;
    if (mode === 'tung_nguoi') for (const x of items) jobs.push({ code: `${PROGRESS_STAFF_JOB}:${x.key}:${x.r.id}`, ho_ten: x.owner, text: staffZaloOne({ owner: x.owner, title: x.r.title, message: (x.r.message ?? '') }), so: count(x.r.title), ds: [{ nguoi_phu_trach: x.owner, tieu_de: x.r.title, noi_dung: (x.r.message ?? '') }] });
    else {
      const byDay = new Map<string, typeof items>();
      for (const x of items) { const d = this.vnDate(x.r.createdAt); byDay.set(d, [...(byDay.get(d) ?? []), x]); }
      for (const [d, xs] of byDay) jobs.push({ code: `${PROGRESS_STAFF_JOB}:all:${d.replace(/-/g, '')}-${xs[xs.length - 1].r.id}`, ho_ten: 'Nhóm nhân viên', text: staffZaloAll(xs.map((x) => ({ owner: x.owner, title: x.r.title, message: (x.r.message ?? '') }))), so: xs.reduce((n, x) => n + count(x.r.title), 0), ds: xs.map((x) => ({ nguoi_phu_trach: x.owner, tieu_de: x.r.title, noi_dung: (x.r.message ?? '') })) });
    }
    const done = new Set((await this.prisma.n8nJob.findMany({ where: { ok: true, jobCode: { in: jobs.map((j) => j.code) } }, select: { jobCode: true } })).map((j) => j.jobCode));
    return jobs.filter((j) => !done.has(j.code)).map((j) => ({ ma_viec: j.code, loai: PROGRESS_STAFF_JOB, doi_tuong: 'nhom', hv_id: '', ho_ten: j.ho_ten, sdt: '', du_lieu: { che_do: mode, nhom: pa.zaloNhom, so_hoc_vien: j.so, tin_nhan: j.text, cac_tin: j.ds } }));
  }

  /** Tin thông báo khác (đổi/hủy lịch, nhắc học phí, nhắc hạn đóng đợt) đang chờ báo Zalo trong hàng đợi "Cần báo Zalo": gộp thành một tin cho mỗi học viên. */
  private noticeItems(raw: unknown, maxAgeHours: number, from = 0): QueueItem[] {
    const since = Math.max(Date.now() - maxAgeHours * 3600e3, from);
    return (Array.isArray(raw) ? (raw as QueueItem[]) : []).filter((x) => x && !NOTICE_SKIP_TYPES.includes(x.type) && Date.parse(x.at) >= since);
  }
  private async noticeJobs(byStudent: Map<number, any>, zaloBy: Map<number, string>, hangOf: (s: any) => string, maxAge: number, from = 0, xacNhanOn = false, ghi = false): Promise<any[]> {
    const tasks = await this.prisma.zaloTask.findMany({ where: { status: 'pending', studentId: { in: [...byStudent.keys()] }, updatedAt: { gte: new Date(Date.now() - maxAge * 3600e3) } }, orderBy: { id: 'asc' } });
    if (!tasks.length) return [];
    const center = String(((await this.settings.get<Record<string, any>>('dtlx_qldt_notify_settings', {})) ?? {}).contact_center_name ?? '').trim();
    const schools = normalizeSchools(await this.settings.get(SCHOOLS_KEY, null)), moc = Math.max(Date.now() - maxAge * 3600e3, from);
    const out: any[] = [], studentIds = [...new Set(tasks.map((t) => t.studentId))], existing = await this.xacNhan.existingKeysOf(studentIds), confirmed = xacNhanOn ? await this.xacNhan.keysOf(studentIds) : new Map<number, Set<string>>();
    for (const t of tasks) {
      const cur = await this.tinMoi.lamMoi(t.studentId, (t.items as unknown as QueueItem[]) ?? []);   // link, CCCD, số nợ, lịch lấy lại lúc gửi
      if (!cur.length || cur.every((x) => itemPast(x, nowVN()))) { if (ghi) await this.prisma.zaloTask.updateMany({ where: { id: t.id, status: 'pending' }, data: { status: 'skipped', doneBy: 0, doneAt: new Date(), note: 'Tin đã lỗi thời (hết nợ, chưa tới hạn hoặc buổi học đã qua), hệ thống tự bỏ qua' } }); continue; }
      const base = this.noticeItems(cur, maxAge, from), st = byStudent.get(t.studentId), live = liveItems(base, nowVN(), existing.get(t.studentId));
      // Tin xác nhận đã gửi ngay cho buổi đó thì không đưa lại tin lịch của buổi đó vào thong_bao
      const items = live.filter((x) => { const ev = x.type === 'schedule' ? eventOf(`${x.title} ${x.message}`) : null; return !(ev && ev.start && confirmed.get(t.studentId)?.has(`${ev.date} ${ev.start}`)); });   // nội dung gửi bỏ tin lỗi thời
      if (!items.length || !st) continue;
      // Tin gửi link học online đi thành một việc riêng (có loai_tin), các tin còn lại gộp một việc
      for (const nhom of ['link', 'khac'] as const) {
        const gui = items.filter((x) => nhomCua(x) === nhom); if (!gui.length) continue;
        const code = maThongBao(hvIdOf(st.id), t.id, tinCuaNhom(t.items, nhom, moc));   // mã theo tin GỐC đang lưu, cùng cách tính với closeNotice
        if (await this.prisma.n8nJob.findFirst({ where: { jobCode: code, ok: true }, select: { id: true } })) continue;
        out.push({ ma_viec: code, loai: 'thong_bao', doi_tuong: 'hoc_vien', hv_id: hvIdOf(st.id), ho_ten: st.fullName, sdt: st.phone ?? '', zalo_id: zaloBy.get(st.id) ?? '', hang: hangOf(st), lan: 1,
          du_lieu: { ...(nhom === 'link' ? duLieuLink(gui[0].message, schools, gui[0].key) : {}), tin_nhan: composeZaloText(st.fullName, gui, center), cac_tin: gui.map((x) => ({ loai: x.type, tieu_de: x.title, noi_dung: x.message, luc: x.at, ma_buoi: this.maBuoiOf(hvIdOf(st.id), x) })) } });
      }
    }
    return out;
  }

  /** Mã buổi mà một tin lịch nhắc tới (rỗng nếu tin không nêu ngày giờ hoặc không rõ loại buổi). */
  private maBuoiOf(hv: string, x: QueueItem): string {
    const e = x.type === 'schedule' ? eventOf(`${x.title} ${x.message}`) : null, k = kindOfText(`${x.title} ${x.message}`);
    if (!e || !e.start || !k) return '';
    return buoiCode(k === 'lt' ? 'lt_truc_tiep' : k, hv, e.date, e.start);
  }

  /** n8n đã báo xong: dọn hàng đợi "Cần báo Zalo" để nhân viên không phải báo tay lại. */
  private async closeNotice(code: string, studentId: number, kenh = '') {
    if (kenh === 'gui_tay' || kenh === 'nhom') return;   // tin CHƯA tới học viên: giữ việc ở "Cần báo Zalo" tới khi nhân viên bấm "Đã báo"

    const maxAge = (await this.rules()).noticeMaxAgeHours;
    const bm = BUOI_CODE_RE.exec(code);
    if (bm) {   // đã nhắc buổi học: gỡ tin nhắc trùng buổi đó khỏi hàng đợi để nhân viên không báo tay lại
      const date = `${bm[3].slice(0, 4)}-${bm[3].slice(4, 6)}-${bm[3].slice(6)}`, start = `${bm[4].slice(0, 2)}:${bm[4].slice(2)}`;
      const sess = await this.prisma.session.findMany({ where: { date: dateToDb(date), startTime: start }, select: { id: true } }), task = sess.length ? await this.prisma.zaloTask.findFirst({ where: { studentId, status: 'pending' }, orderBy: { id: 'desc' } }) : null;
      if (!task) return;
      const prev = Array.isArray(task.items) ? (task.items as unknown as QueueItem[]) : [], left = prev.filter((x) => !(x.type === 'reminder' && sess.some((r) => String(x.key).includes(`reminder-${r.id}-`))));
      if (left.length === prev.length) return;
      if (left.length) await this.prisma.zaloTask.update({ where: { id: task.id }, data: { items: left as any } });
      else await this.prisma.zaloTask.updateMany({ where: { id: task.id, status: 'pending' }, data: { status: 'done', doneBy: 0, doneAt: new Date(), note: 'n8n đã nhắc buổi học' } });
      return;
    }
    const m = /^thong_bao:[0-9a-z]{1,10}:(\d+)-([0-9a-f]{8})$/.exec(code); if (!m) return;
    const task = await this.prisma.zaloTask.findFirst({ where: { id: Number(m[1]), studentId, status: 'pending' } });
    const hv = hvIdOf(studentId), nhom = task ? (['link', 'khac'] as const).find((n) => { const ds = tinCuaNhom(task.items, n, Date.now() - maxAge * 3600e3); return ds.length > 0 && maThongBao(hv, task.id, ds) === code; }) : undefined;
    if (!task || !nhom) return;   // có tin mới gộp vào sau lúc n8n lấy việc: giữ lại để gửi lượt sau
    // Giữ lại tin KHÔNG nằm trong việc vừa gửi: tin n8n không gửi được, tin nhắc của buổi chưa diễn ra, tin link (khi việc vừa gửi là các tin khác) và ngược lại
    const con = ((Array.isArray(task.items) ? task.items : []) as unknown as QueueItem[]).filter((x) => NOTICE_SKIP_TYPES.includes(x.type) ? !itemPast(x, nowVN()) && (x.type !== 'reminder' || eventOfAny(`${x.title} ${x.message}`)) : nhomCua(x) !== nhom && !itemPast(x, nowVN()));
    if (con.length) await this.prisma.zaloTask.updateMany({ where: { id: task.id, status: 'pending' }, data: { items: con as any } });
    else await this.prisma.zaloTask.updateMany({ where: { id: task.id, status: 'pending' }, data: { status: 'done', doneBy: 0, doneAt: new Date(), note: `n8n đã báo khách qua Zalo${kenh ? ' (' + kenh.toUpperCase() + ')' : ''}` } });
    await this.audit.log(SYSTEM, 'update', 'bao-zalo', task.id, 'n8n đã báo khách qua Zalo').catch(() => undefined);
  }

  /**
   * API 6: học viên văn phòng tỉnh được đón vào ngày `ngay` để đi học (sân thô / cảm ứng / thi) vào một ngày SAU đó: một dòng `loai: "don_ruoc"`
   * (mã dr-<hv>-<ngày>-<giờ đón>) để tin 19h hôm trước nhắc giờ đón. Đón cùng ngày học thì dòng đón đã nằm trong tin của buổi học.
   */
  private async donRuocRows(ngay: string, when: string, thu: Set<number>): Promise<any[]> {
    const infos = (await pickupRideInfos(this.prisma, { datSession: { date: dateToDb(ngay) } })).filter((x) => x.ngayHoc !== ngay && x.chieu === 'di');
    if (!infos.length) return [];
    const ids = [...new Set(infos.map((x) => x.studentId))];
    const sts = new Map((await this.prisma.student.findMany({ where: { id: { in: ids }, status: { in: ACTIVE_FOR_TRAINING } }, select: { id: true, fullName: true, phone: true, licenseClass: true } })).map((x) => [x.id, x]));
    const zalo = new Map<number, string>(); for (const z of await this.prisma.zaloContact.findMany({ where: { studentId: { in: ids }, following: true }, orderBy: [{ lastInteractAt: 'desc' }, { id: 'desc' }], select: { studentId: true, userId: true } })) if (!zalo.has(z.studentId)) zalo.set(z.studentId, z.userId);
    const TEN: Record<string, string> = { san_tho: 'học sân thô', cam_ung: 'học cảm ứng', thi: 'đi thi' }, dmy = (d: string) => d.split('-').reverse().join('/');
    const out: any[] = [];
    for (const x of infos) {
      const st = sts.get(x.studentId); if (!st) continue;
      const hv = hvIdOf(st.id), day = dmy(ngay);
      const tin = [`Chào ${st.fullName}, trung tâm nhắc lịch đón ${when} (${day}):`, `• ${pickupLine(x)}`, ...(x.xe ? [`• Xe: ${x.xe}`] : []), `• Đón để ${TEN[x.kind] ?? 'đi học'} ngày ${dmy(x.ngayHoc)}`, ...(x.gioVe ? [`• Dự kiến về tới trung tâm lúc ${x.gioVe}`] : [])].join('\n');
      out.push({ ma_buoi: `dr-${hv}-${ngay.replace(/-/g, '')}-${(x.gioDon || '00:00').replace(':', '')}`, hv_id: hv, ho_ten: st.fullName, sdt: st.phone ?? '', zalo_id: zalo.get(st.id) ?? '', hang: hangLabel(st.licenseClass, undefined), loai: 'don_ruoc', bat_dau: x.gioDon, ket_thuc: x.gioVe, dia_diem: x.diaChi, link_hoc: '', giao_vien: x.giaoVien, xe: x.xe, link_xac_nhan: '', sdt_giao_vien: x.sdtGiaoVien,
        ruoc: pickupRuocOut(x), buoi_hoc: { loai: x.kind, ngay: x.ngayHoc }, tin_nhan: tin, da_nhac_qua_app: false, ho_so_thu: thu.has(st.id) });
    }
    return out;
  }
  /**
   * API 6: chặng về (chở học viên tỉnh về sau buổi học) chạy vào ngày `ngay`: một dòng `loai: "tra_ruoc"` (mã tr-<hv>-<ngày>-<giờ xuất phát>),
   * `bat_dau` = giờ xuất phát ở trung tâm, `ket_thuc` = giờ tới điểm trả, kèm `ruoc_ve`. Chỉ khi bật loại tin ghép rước.
   */
  private async traRuocRows(ngay: string, when: string, thu: Set<number>): Promise<any[]> {
    const infos = (await pickupRideInfos(this.prisma, { chieu: 've', datSession: { date: dateToDb(ngay) } }));
    if (!infos.length) return [];
    const ids = [...new Set(infos.map((x) => x.studentId))];
    const sts = new Map((await this.prisma.student.findMany({ where: { id: { in: ids }, status: { in: ACTIVE_FOR_TRAINING } }, select: { id: true, fullName: true, phone: true, licenseClass: true } })).map((x) => [x.id, x]));
    const zalo = new Map<number, string>(); for (const z of await this.prisma.zaloContact.findMany({ where: { studentId: { in: ids }, following: true }, orderBy: [{ lastInteractAt: 'desc' }, { id: 'desc' }], select: { studentId: true, userId: true } })) if (!zalo.has(z.studentId)) zalo.set(z.studentId, z.userId);
    const TEN: Record<string, string> = { san_tho: 'sân thô', cam_ung: 'cảm ứng' }, dmy = (d: string) => d.split('-').reverse().join('/');
    const out: any[] = [];
    for (const x of infos) {
      const st = sts.get(x.studentId); if (!st) continue;
      const hv = hvIdOf(st.id), day = dmy(ngay);
      const tin = [`Chào ${st.fullName}, trung tâm nhắc lịch chở về ${when} (${day}):`, `• Sau buổi ${TEN[x.kind] ?? 'học'}${x.ngayHoc !== ngay ? ` ngày ${dmy(x.ngayHoc)}` : ''}, xuất phát ở trung tâm lúc ${x.gioDon}`, ...(x.gioTra ? [`• Dự kiến tới ${x.diaChi || 'điểm trả đã hẹn'} lúc ${x.gioTra}`] : []), ...(x.giaoVien ? [`• Thầy ${x.giaoVien}${x.sdtGiaoVien ? ': ' + x.sdtGiaoVien : ''}`] : []), ...(x.xe ? [`• Xe: ${x.xe}`] : [])].join('\n');
      out.push({ ma_buoi: `tr-${hv}-${ngay.replace(/-/g, '')}-${(x.gioDon || '00:00').replace(':', '')}`, hv_id: hv, ho_ten: st.fullName, sdt: st.phone ?? '', zalo_id: zalo.get(st.id) ?? '', hang: hangLabel(st.licenseClass, undefined), loai: 'tra_ruoc', bat_dau: x.gioDon, ket_thuc: x.gioTra, dia_diem: x.diaChi, link_hoc: '', giao_vien: x.giaoVien, xe: x.xe, link_xac_nhan: '', sdt_giao_vien: x.sdtGiaoVien,
        ruoc_ve: pickupRuocOut(x), buoi_hoc: { loai: x.kind, ngay: x.ngayHoc }, tin_nhan: tin, da_nhac_qua_app: false, ho_so_thu: thu.has(st.id) });
    }
    return out;
  }


  /** Mã việc n8n đã báo "bo_qua" trong `days` ngày gần nhất (hết hạn thì việc được tạo lại nếu học viên còn đúng điều kiện). */
  async boQuaCodes(codes: string[], days: number): Promise<Set<string>> {
    if (!codes.length) return new Set();
    const rows = await this.prisma.n8nJob.findMany({ where: { channel: 'bo_qua', ok: false, jobCode: { in: codes }, sentAt: { gte: new Date(Date.now() - days * 86400e3) } }, select: { jobCode: true } });
    return new Set(rows.map((r) => r.jobCode));
  }

  /** Đã đóng học phí đợt 1 chưa, cùng cách tính với API 3 (đăng ký lý thuyết). */
  private async daDongDot1(studentId: number): Promise<boolean> { return this.xacNhan.daDongDot1(studentId); }

  /**
   * n8n báo một tin KHÔNG tới được học viên (thiếu SĐT, ZBS lỗi, chuyển gửi tay): đưa vào "Cần báo Zalo" để nhân viên liên hệ, kèm lý do.
   *  - thong_bao, nhac_buoi_hoc: tin đã có sẵn trong hàng đợi và được giữ lại, không thêm.
   *  - xac_nhan_lich: chỉ khi NHÂN VIÊN đổi / hủy buổi, và gồm cả học viên chưa quan tâm OA (tự học viên đăng ký, đổi, hủy thì họ đã thấy kết quả).
   *  - `cu`: lần báo trước của cùng mã việc; n8n gửi lại yêu cầu trong ngày thì không tạo thêm (nhân viên có thể đã xử lý xong).
   */
  private async traLaiNhanVien(kind: string, code: string, studentId: number, kq: { channel: string; error: string }, cu: { channel: string; ok: boolean; sentAt: Date } | null) {
    if (kind === 'nhac_buoi_hoc' || (NOTICE_JOB_KINDS as readonly string[]).includes(kind)) return;
    if (cu && !(cu.channel !== kq.channel || Date.now() - cu.sentAt.getTime() > 86400e3)) return;
    const boQua = kq.channel === 'bo_qua', ma = kq.error.split(':')[0], ly_do = boQua ? (ma === 'khong_co_sdt' ? 'Thiếu SĐT' : ma === 'khong_quan_tam_oa' ? 'Chưa quan tâm OA' : boQuaText(kq.error)) : 'n8n chuyển gửi tay';
    if (kind === 'xac_nhan_lich') {
      if (boQua && ![...BO_QUA_CAN_NGUOI, 'khong_quan_tam_oa', 'khong_co_zalo'].includes(ma)) return;
      const r = await this.prisma.xacNhanLich.findUnique({ where: { maViec: code } }), p = (r?.payload ?? {}) as Record<string, any>, tin = r && r.nguon === 'nhan_vien' && r.suKien !== 'dang_ky' ? tinDoiHuy(p) : null;
      if (tin) await this.hangDoi.traLai(studentId, { ...tin, key: `n8n-xn-${code}`, ly_do }, [r!.moiKey, r!.cuKey].filter(Boolean));
      return;
    }
    if (boQua && !BO_QUA_CAN_NGUOI.includes(ma)) return;
    let du = this.duLieuViec.get(code);
    if (!du && (kind === GHEP_RUOC_JOB || kind === THONG_BAO_KHOA_JOB)) du = (await this.prisma.xacNhanLich.findUnique({ where: { maViec: code }, select: { payload: true } }))?.payload as any;
    if (!du && kind !== HO_SO_MOI_JOB) du = (await this.pendingJobs('')).viec.find((v) => v.ma_viec === code)?.du_lieu;   // máy chủ vừa khởi động lại: tính lại nội dung việc
    const tin = tinTraLai(kind, du ?? {});
    if (tin) await this.hangDoi.traLai(studentId, { ...tin, key: `n8n-viec-${code}`, ly_do });
  }

  /** API 2: n8n báo kết quả gửi một việc; lưu Zalo ID cho lần sau. */
  async markSent(b: any) {
    const code = String(b?.ma_viec ?? '').trim(), bm = BUOI_CODE_RE.exec(code);
    // ma_viec của việc trong API 1, hoặc ma_buoi của API 6 (nhắc buổi học)
    const m = bm ? [code, 'nhac_buoi_hoc', bm[2], ''] : /^([a-z_]{3,30}):([0-9a-z]{1,10}):([\w-]{1,40})$/.exec(code);
    if (!m || !(JOB_KINDS as readonly string[]).concat(['nhac_buoi_hoc']).includes(m[1])) throw err(400, 'du_lieu_sai', 'ma_viec không hợp lệ.');
    const boQua = b?.trang_thai === 'bo_qua';
    if (b?.trang_thai !== undefined && !boQua) throw err(400, 'du_lieu_sai', 'trang_thai chỉ nhận bo_qua.');
    if (boQua && !Object.keys(BO_QUA_LY_DO).includes(String(b?.ly_do ?? ''))) throw err(400, 'du_lieu_sai', 'ly_do chỉ nhận tat_trong_n8n, khong_quan_tam_oa, khong_co_zalo, khong_co_sdt, zbs_loi hoặc hang_A_khong_gui.');
    const kenh = boQua ? 'bo_qua' : String(b?.kenh ?? '');
    if (!boQua && !['oa', 'zbs', 'gui_tay', 'nhom'].includes(kenh)) throw err(400, 'du_lieu_sai', 'kenh chỉ nhận oa, zbs, gui_tay hoặc nhom.');
    if (!boQua && typeof b?.ok !== 'boolean') throw err(400, 'du_lieu_sai', 'ok phải là true hoặc false.');
    const staffJob = m[1] === PROGRESS_STAFF_JOB || m[1] === SAN_THO_DD_JOB || m[1] === CHO_GHEP_RUOC_JOB;   // việc nhắn nhóm nhân viên: không gắn học viên nào
    const studentId = staffJob ? 0 : parseHvId(m[2]);
    if (!staffJob) {
      if (b?.hv_id !== undefined && b.hv_id !== '' && parseHvId(b.hv_id) !== studentId) throw err(400, 'du_lieu_sai', 'hv_id không khớp với ma_viec.');
      const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { id: true } });
      if (!st) throw err(404, 'khong_thay_hoc_vien', 'Không tìm thấy học viên của việc này.');
    }
    const zalo = String(b?.zalo_id ?? '').trim();
    if (zalo && !/^\d{5,30}$/.test(zalo)) throw err(400, 'du_lieu_sai', 'zalo_id phải là dãy số.');
    const at = b?.luc ? new Date(String(b.luc)) : new Date(), sentAt = Number.isNaN(at.getTime()) ? new Date() : at;
    const old = await this.prisma.n8nJob.findUnique({ where: { jobCode: code } });
    if (boQua) {
      if (old?.ok) return { ok: true };   // đã gửi được rồi thì không đổi thành bỏ qua
      const d = { studentId, kind: m[1], channel: 'bo_qua', ok: false, error: `${b.ly_do}${String(b?.loi ?? '').trim() ? ': ' + String(b.loi).trim() : ''}`.slice(0, 300), sentAt: new Date() };
      if (!staffJob) await this.traLaiNhanVien(m[1], code, studentId, d, old).catch((e) => this.log.warn(`Không đưa được tin bỏ qua vào Cần báo Zalo: ${String(e?.message ?? e).slice(0, 160)}`));
      await this.prisma.n8nJob.upsert({ where: { jobCode: code }, create: { jobCode: code, ...d }, update: d });
      if (m[1] === 'xac_nhan_lich' || m[1] === GHEP_RUOC_JOB || m[1] === HO_SO_MOI_JOB || m[1] === THONG_BAO_KHOA_JOB) await this.xacNhan.markDone(code);   // n8n đã xử lý (bỏ qua): xong, không trả lại
      return { ok: true };
    }
    const data = { studentId, kind: m[1], channel: kenh, ok: b.ok || !!old?.ok, error: b.ok ? '' : String(b?.loi ?? '').slice(0, 300), sentAt };
    if (!staffJob && b.ok && (kenh === 'gui_tay' || kenh === 'nhom')) await this.traLaiNhanVien(m[1], code, studentId, data, old).catch((e) => this.log.warn(`Không đưa được tin gửi tay vào Cần báo Zalo: ${String(e?.message ?? e).slice(0, 160)}`));
    await this.prisma.n8nJob.upsert({ where: { jobCode: code }, create: { jobCode: code, ...data }, update: old?.ok && !b.ok ? {} : data });   // đã gửi được thì không bị báo lỗi đè lại
    if (zalo && b.ok && !staffJob) {
      const c = await this.prisma.zaloContact.findUnique({ where: { userId: zalo } });
      // lastInteractAt để TRỐNG: đây chỉ là Zalo ID n8n tìm được, không phải lần học viên nhắn cho OA (mốc này quyết định còn trong cửa sổ được nhắn hay không)
      if (!c) await this.prisma.zaloContact.create({ data: { userId: zalo, studentId, following: true, lastInteractAt: null } });
      else if (c.studentId === 0 || c.studentId === studentId) await this.prisma.zaloContact.update({ where: { userId: zalo }, data: { studentId } });   // gửi được tin không có nghĩa là đang quan tâm: trạng thái chỉ đổi theo API 8
      else { const me = await this.prisma.student.findUnique({ where: { id: studentId }, select: { id: true, phone: true } }); const t = me ? await this.zaloTransferable(c.studentId, me) : { ok: false, why: '' };
        if (t.ok) { await this.prisma.zaloContact.update({ where: { userId: zalo }, data: { studentId } }); await this.audit.log(SYSTEM, 'update', 'hoc-vien', studentId, `Chuyển Zalo ID sang hồ sơ này (${t.why})`).catch(() => undefined); } }
    }
    if (m[1] === 'xac_nhan_lich' || m[1] === GHEP_RUOC_JOB || (m[1] === HO_SO_MOI_JOB && data.ok) || m[1] === THONG_BAO_KHOA_JOB) await this.xacNhan.markDone(code);
    if (m[1] === HO_SO_MOI_JOB && !data.ok) await this.xacNhan.traLaiApi1(code);
    if (m[1] === HO_SO_MOI_JOB && b.ok && (await this.daDongDot1(studentId)) && !(await this.theory.lichTom([studentId])).has(studentId)) {   // học viên đã có lịch thì tin chào không mời chọn hình thức, không tính là lần mời
        // tin chào đã mời lý thuyết: tính là lần mời 1 (hồ sơ đã đóng đợt 1; chưa đóng thì đóng xong sẽ được mời) để API 1 không mời lại hôm sau (nhắc lại sau remindEveryDays ngày nếu chưa chọn)
      const inv = `moi_ly_thuyet:${m[2]}:1`;
      const cu = await this.prisma.n8nJob.findUnique({ where: { jobCode: inv } }), d = { studentId, kind: 'moi_ly_thuyet', channel: kenh, ok: true, error: '', sentAt };
      if (!cu?.ok) await this.prisma.n8nJob.upsert({ where: { jobCode: inv }, create: { jobCode: inv, ...d }, update: d });   // kể cả lần mời trước bị lỗi hoặc bỏ qua: tin chào vừa gửi đã mời rồi
    }
    if (b.ok && ([...NOTICE_JOB_KINDS, 'nhac_buoi_hoc'] as readonly string[]).includes(m[1])) await this.closeNotice(code, studentId, kenh).catch(() => undefined);
    return { ok: true };
  }

  /** Số liệu DAT của học viên cho việc moi_dat: km, giờ, giờ chạy tối đã học và còn cần (theo chương trình học). */
  datStats(items: { row: any; value: number; hours: number }[]): Record<string, number> {
    const dt = items.find((x) => x.row.loai === 'duong_truong'), night = items.find((x) => x.row.loai === 'ban_dem');
    const kmRow = dt?.row.don_vi === 'km';
    const auto = items.find((x) => x.row.loai === 'xe_tu_dong'), km = kmRow ? dt!.value : 0, gio = dt ? dt.hours : 0, gioDem = night ? night.value : 0;
    return { km, gio, gio_dem: gioDem, km_can: kmRow ? dt!.row.so_luong : 0, gio_can: dt ? (dt.row.gio_kem ?? (dt.row.don_vi === 'gio' ? dt.row.so_luong : 0)) : 0, gio_dem_can: night ? night.row.so_luong : 0,
      km_da_chay: km, gio_da_hoc: gio, gio_dem_da_hoc: gioDem, gio_so_tu_dong_da_hoc: auto ? auto.value : 0, gio_so_tu_dong_can: auto ? auto.row.so_luong : 0 };
  }

  /** API 4: link đăng ký thực hành. */
  async practiceLink(q: any) {
    const cat = String(q?.cat ?? 'san_tho'), booking: Record<string, string> = { san_tho: 'san_tho', sa_hinh: 'sa_hinh', cam_ung: 'sa_hinh', dat: 'duong_truong' };   // cảm ứng là học cảm ứng sa hình: dùng chung trang sa hình
    if (cat !== 'ghep_ruoc' && !booking[cat]) throw err(400, 'cat_chua_ho_tro', 'cat chỉ nhận san_tho, sa_hinh, cam_ung, dat hoặc ghep_ruoc.');
    const st = await this.student(q?.hv_id, q?.sdt);
    if (cat !== 'ghep_ruoc') return { hv_id: hvIdOf(st.id), ...(await this.sanTho.linkForN8n(st.id, booking[cat])) };
    const origin = publicOrigin();
    if (!origin) throw err(400, 'du_lieu_sai', 'Chưa cấu hình địa chỉ website (WEB_ORIGIN) nên chưa tạo được liên kết.');
    const { token, exp } = makeSanThoToken(st.id, jwtSecret()), s = await this.ghepRuoc.stateForN8n(st.id);
    return { hv_id: hvIdOf(st.id), url: `${origin}/admin/dang-ky-ghep-ruoc?t=${token}`, t: token, han: expDate(exp), state: s.state, message: s.message, da_hoc: 0, da_xep: s.da_xep, can: s.can };
  }
}

/** Kênh gửi của một việc trong API 1: thong_bao tự chọn tiến độ / khác; tin báo nhóm nhân viên không có kênh (rỗng). */
export function kenhOf(v: { loai: string; du_lieu?: any }, rules: { kenhGui: Record<string, string> }): string {
  if (v.loai === 'thong_bao') {
    const tin: { tieu_de?: string }[] = Array.isArray(v.du_lieu?.cac_tin) ? v.du_lieu.cac_tin : [];
    if (v.du_lieu?.loai_tin) return rules.kenhGui[v.du_lieu.loai_tin] ?? '';   // tin gửi link học online có kênh riêng
    return rules.kenhGui[tin.length > 0 && tin.every((x) => x.tieu_de === PROGRESS_ALERT_TITLE) ? 'thong_bao_tien_do' : 'thong_bao_khac'] ?? '';
  }
  return rules.kenhGui[v.loai] ?? '';
}

/** Màn hình CMS (quản trị): chỉnh các mốc ngày nhắc việc cho n8n. */
@Controller('n8n-rules')
export class N8nRulesController {
  constructor(private s: N8nApiService) {}
  @AdminOnly() @Get() get() { return this.s.rulesView(); }
  @AdminOnly() @Put() put(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.saveRules(u, b); }
}

@Controller('n8n')
@Public()
@UseGuards(N8nKeyGuard)
export class N8nApiController {
  constructor(private s: N8nApiService) {}
  @Post('ly-thuyet/dang-ky') async enroll(@Body() b: any, @Body('request_id') rid: string, @Res({ passthrough: true }) res: any) {
    const r = await this.s.once(rid, 'ly-thuyet', () => this.s.enrollTheory(b));
    res.status(r.status);
    return r.body;
  }
  @Post('zalo-id') async zaloId(@Body() b: any, @Res({ passthrough: true }) res: any) {
    const r = await this.s.once(b?.request_id, 'zalo-id', () => this.s.saveZaloId(b), 200);
    res.status(r.status);
    return r.body;
  }
  @Get('viec-can-nhan') jobs(@Query('ngay') ngay: string) { return this.s.pendingJobs(ngay, false, true); }
  @Post('da-gui') async sent(@Body() b: any, @Res({ passthrough: true }) res: any) {
    const r = await this.s.once(b?.request_id, 'da-gui', () => this.s.markSent(b), 200);
    res.status(r.status);
    return r.body;
  }
  @Post('treo-gio') async treo(@Body() b: any, @Res({ passthrough: true }) res: any) {
    const r = await this.s.once(b?.request_id, 'treo-gio', () => this.s.treoGio(b), 200);
    res.status(r.status);
    return r.body;
  }
  @Post('tk-treo-gio') async tkTreo(@Body() b: any, @Res({ passthrough: true }) res: any) {
    const r = await this.s.once(b?.request_id, 'tk-treo-gio', () => this.s.tkTreoGio(b), 200);
    res.status(r.status);
    return r.body;
  }
  @Get('buoi-hoc') buoi(@Query('ngay') ngay: string) { return this.s.buoiHoc(ngay); }
  @Get('link-thuc-hanh') link(@Query() q: any) { return this.s.practiceLink(q); }
}
