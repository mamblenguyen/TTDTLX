import { lessonEndsOf } from '../sessions/pickup-info';
import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../common/settings.service';
import { TestEnvService } from '../common/test-env.service';
import { testAllowsHv } from '../common/test-env';
import { laHangA } from '../common/pham-vi-gui';
import { INACTIVE_STATUSES } from '../common/constants';
import { BuoiLoai, buoiCode, buoiLoai, normalizeN8nRules } from '../common/n8n-jobs';
import { firstInstallmentPaid, hangLabel, hvIdOf } from '../common/n8n-api';
import { paidAmount } from '../common/student-rules';
import { LichEvent, SessSnap, onLich, snapKey } from '../common/lich-bus';
import { addDays, dateToDb, dbToDate, nowVN } from '../common/time';
import { QueueItem, isTheoryTin, liveItems } from '../common/zalo-queue';
import { N8nHookService } from './n8n-hook.service';
import { LichLyThuyet, TheoryService } from '../sessions/theory.service';
import { theoryLicenseOk } from '../common/theory';
import { onHoSoMoi } from '../common/hook-bus';
import { keysFromText, localPhone } from '../common/zalo-cs';
import { HO_SO_MOI_JOB, KHAI_GIANG_SU_KIEN, daysBetween } from '../common/n8n-jobs';
import { khoaOf } from '../common/khoa-info';

const TEN_LOAI: Record<string, string> = { lt_online: 'Lý thuyết online', lt_truc_tiep: 'Lý thuyết trực tiếp', san_tho: 'Sân thô', dat: 'DAT', sa_hinh: 'Sa hình', cam_ung: 'Cảm ứng' };
const timeoutMs = () => Number(process.env.N8N_HOOK_TIMEOUT_MS) || 8000;
const MAX_TRY = 3, RETRY_MS = () => (process.env.N8N_XAC_NHAN_RETRY_MS ? Number(process.env.N8N_XAC_NHAN_RETRY_MS) : 60_000);

/** Tin chào hồ sơ mới: thử lại cách 3 phút (n8n đang khởi động lại hoặc workflow vừa bật lại thì vẫn kịp). */
const HSM_RETRY_MS = () => (process.env.N8N_XAC_NHAN_RETRY_MS ? Number(process.env.N8N_XAC_NHAN_RETRY_MS) : 180_000);
const HSM_LAST_KEY = 'n8n_hsm_goi_cuoi';
/** Lần gọi webhook hồ sơ mới gần nhất, để văn phòng xem ở CMS. `httpStatus` 0 = không kết nối được. `con_thu` = sẽ tự gọi lại. */
export interface HsmGoiCuoi { luc: string; hv_id: string; ho_ten: string; ok: boolean; httpStatus: number; lan: number; loi: string; con_thu: boolean }

/** Phần lịch lý thuyết trong tin chào (ho_so_moi): học viên đã có lịch thì n8n gửi lịch, không mời chọn hình thức nữa. */
export const lyThuyetChao = (x?: LichLyThuyet) => (x ? { da_co_lich_ly_thuyet: true, buoi_ly_thuyet_tiep_theo: x.tiep, so_buoi_con_lai: x.conLai } : { da_co_lich_ly_thuyet: false });

/**
 * Tin xác nhận đăng ký / đổi / hủy buổi học (loại `xac_nhan_lich`), gửi NGAY cho n8n qua webhook thay vì chờ 8h05.
 * Mặc định TẮT (`loaiBat.xac_nhan_lich`). Webhook lỗi: thử lại 3 lần cách 1 phút, vẫn lỗi (hoặc chưa nhập địa chỉ webhook) thì đưa vào API 1 với cùng `ma_viec`.
 */
@Injectable()
export class N8nXacNhanService implements OnApplicationBootstrap, OnApplicationShutdown {
  private log = new Logger('XacNhanLich'); private timer: NodeJS.Timeout | null = null;
  constructor(private prisma: PrismaService, private settings: SettingsService, private testEnv: TestEnvService, private hook: N8nHookService, private theory: TheoryService) {}
  onApplicationBootstrap() {
    onLich((e) => void this.handle(e).catch((err) => this.log.warn(`Tin xác nhận lịch lỗi: ${String(err?.message ?? err).slice(0, 120)}`)));
    onHoSoMoi((id) => void this.handleHoSoMoi(id).catch((err) => this.log.warn(`Tin hồ sơ mới lỗi: ${String(err?.message ?? err).slice(0, 120)}`)));
    this.timer = setInterval(() => void this.retry().catch(() => undefined), RETRY_MS()); this.timer.unref?.();
  }
  onApplicationShutdown() { onLich(null); onHoSoMoi(null); if (this.timer) clearInterval(this.timer); }

  private async rules() { return normalizeN8nRules(await this.settings.get('n8n_rules', null)); }
  private loaiOf(s: SessSnap): BuoiLoai | null { const l = buoiLoai({ type: s.type, category: s.category, classId: s.classId }, s.online); return l && l !== 'thi' ? l : null; }
  private async buoiObj(hv: string, s: SessSnap) {
    const loai = this.loaiOf(s); if (!loai) return null;
    const [t, v] = await Promise.all([s.teacherId ? this.prisma.staff.findUnique({ where: { id: s.teacherId }, select: { fullName: true } }) : null, s.vehicleId ? this.prisma.vehicle.findUnique({ where: { id: s.vehicleId }, select: { plateNumber: true } }) : null]);
    const le = s.id && s.category === 'duong_truong' ? (await lessonEndsOf(this.prisma, [{ id: s.id, startTime: s.start, endTime: s.end }])).get(s.id) : undefined;   // buổi DAT có rước: giờ học thật
    return { ma_buoi: buoiCode(loai, hv, s.date, s.start), loai, ten_loai: TEN_LOAI[loai] ?? loai, ngay: s.date, bat_dau: s.start, ket_thuc: le?.ket_thuc ?? s.end, dia_diem: s.location, giao_vien: t?.fullName ?? '', xe: v?.plateNumber ?? '', ...(s.diemDen !== undefined && loai === 'dat' ? { diem_den: s.diemDen } : {}) };
  }

  /** Các buổi còn tồn tại từ hôm nay của từng học viên (khóa "yyyy-mm-dd HH:MM"): buổi cá nhân, buổi ghép, buổi lý thuyết của lớp và buổi thi. */
  async existingKeysOf(studentIds: number[]): Promise<Map<number, Set<string>>> {
    const out = new Map<number, Set<string>>(), today = nowVN().date;
    if (!studentIds.length) return out;
    const students = await this.prisma.student.findMany({ where: { id: { in: studentIds } }, select: { id: true, classId: true } });
    const exams = await this.prisma.examSession.findMany({ where: { examDate: { gte: dateToDb(today) } }, select: { examDate: true, data: true } });
    for (const st of students) {
      const s = new Set<string>();
      for (const x of await this.prisma.session.findMany({ where: { date: { gte: dateToDb(today) }, OR: [{ studentId: st.id }, { participants: { some: { studentId: st.id, kind: { in: ['participant', 'guest'] } } } }, ...(st.classId ? [{ classId: st.classId, studentId: null, participants: { none: { kind: 'participant' } } }] : [])] }, select: { date: true, startTime: true } })) s.add(`${dbToDate(x.date)} ${x.startTime}`);
      for (const e of exams) { const d: any = e.data ?? {}; if ((Array.isArray(d.hoc_vien_ids) ? d.hoc_vien_ids : []).includes(st.id) && /^\d{2}:\d{2}$/.test(String(d.gio ?? ''))) s.add(`${dbToDate(e.examDate)} ${d.gio}`); }
      out.set(st.id, s);
    }
    return out;
  }

  /** Gỡ khỏi hàng đợi "Cần báo Zalo" các tin lịch của buổi đã hủy, đã đổi hoặc đã xếp lại (không còn đúng). */
  async purgeStale(studentIds: number[]) {
    const ids = [...new Set(studentIds)]; if (!ids.length) return;
    const existing = await this.existingKeysOf(ids);
    for (const t of await this.prisma.zaloTask.findMany({ where: { studentId: { in: ids }, status: 'pending' } })) {
      const prev = Array.isArray(t.items) ? (t.items as unknown as QueueItem[]) : [], left = liveItems(prev, nowVN(), existing.get(t.studentId));
      if (left.length === prev.length) continue;
      if (left.length) await this.prisma.zaloTask.update({ where: { id: t.id }, data: { items: left as any } });
      else await this.prisma.zaloTask.updateMany({ where: { id: t.id, status: 'pending' }, data: { status: 'skipped', doneBy: 0, doneAt: new Date(), note: 'Tin lịch cũ (buổi đã đổi hoặc hủy), hệ thống tự gỡ' } });
    }
  }

  /** Tin xác nhận "đổi lịch lý thuyết" thay cho các tin "Lịch học lý thuyết" đang chờ báo Zalo của học viên: gỡ các tin đó để không nhận hai tin. */
  private async goTinLyThuyet(studentId: number) {
    for (const t of await this.prisma.zaloTask.findMany({ where: { studentId, status: 'pending' } })) {
      const prev = Array.isArray(t.items) ? (t.items as unknown as QueueItem[]) : [], left = prev.filter((x) => !isTheoryTin(x));
      if (left.length === prev.length) continue;
      if (left.length) await this.prisma.zaloTask.update({ where: { id: t.id }, data: { items: left as any } });
      else await this.prisma.zaloTask.updateMany({ where: { id: t.id, status: 'pending' }, data: { status: 'skipped', doneBy: 0, doneAt: new Date(), note: 'Đã thay bằng tin xác nhận đổi lịch lý thuyết, hệ thống tự gỡ' } });
    }
  }

  async handle(e: LichEvent) {
    await this.purgeStale(e.studentIds).catch((err) => this.log.warn(`Gỡ tin lịch cũ lỗi: ${String(err?.message ?? err).slice(0, 160)}`));   // luôn gỡ tin cũ của buổi đã đổi/hủy, kể cả khi tin xác nhận đang tắt
    const rules = await this.rules(); if (!rules.loaiBat.xac_nhan_lich) return;
    if (e.khongBao) return;   // nhân viên hủy và chọn không báo học viên
    if (e.nguon === 'zalo') return;   // hủy / đổi / đặt qua Zalo: n8n đã trả lời học viên ngay (gui_xac_nhan), không gửi webhook xác nhận lần nữa
    const cfg = rules.xacNhanLich, today = nowVN().date;
    for (const sid of [...new Set(e.studentIds)]) {
      const st = await this.prisma.student.findUnique({ where: { id: sid }, select: { id: true, fullName: true, phone: true, licenseClass: true, status: true, data: true } });
      if (!st || INACTIVE_STATUSES.includes(st.status)) continue;
      const hv = hvIdOf(sid); if (!(await this.testEnv.duocGuiMot(sid))) continue;   // hạng A, A1; ngoài hồ sơ thử / ngày nhập
      let su = e.suKien, cu = e.cu, moi = e.moi;
      // Học viên vừa đổi qua Zalo (L3) rồi chọn xong buổi mới trên link: gom thành MỘT tin "đổi" thay vì hủy rồi đăng ký
      if (su === 'dang_ky' && e.nguon === 'link' && moi) {
        const loai = this.loaiOf(moi), d: any = st.data && typeof st.data === 'object' ? { ...(st.data as any) } : {}, cho = loai ? d.doiCho?.[loai] : null;
        if (cho && String(cho.den) >= today && cho.cu) { su = 'doi'; cu = cho.cu as SessSnap; delete d.doiCho[loai!]; await this.prisma.student.update({ where: { id: sid }, data: { data: d } }); }
      }
      if ((su === 'dang_ky' && !cfg.dangKy) || (su === 'doi' && !cfg.doi) || (su === 'huy' && !cfg.huy)) continue;
      const bMoi = moi && su !== 'huy' ? await this.buoiObj(hv, moi) : null, bCu = cu && su !== 'dang_ky' ? await this.buoiObj(hv, cu) : null;
      if ((su !== 'huy' && !bMoi) || (su !== 'dang_ky' && !bCu)) continue;
      const maBuoi = (su === 'huy' ? bCu! : bMoi!).ma_buoi, moiKey = moi && bMoi ? snapKey(moi) : '', cuKey = cu && bCu ? snapKey(cu) : '';
      const suffix = Date.now().toString(36).slice(-5), maViec = `xac_nhan_lich:${hv}:${su}-${maBuoi}-${suffix}`;
      const zalo = await this.prisma.zaloContact.findFirst({ where: { studentId: sid, following: true }, orderBy: [{ lastInteractAt: 'desc' }, { id: 'desc' }], select: { userId: true } });
      const payload = { request_id: `xn-${su}-${hv}-${maBuoi}-${suffix}`, ma_viec: maViec, loai: 'xac_nhan_lich', su_kien: su, ...(e.lyDo ? { ly_do_doi: e.lyDo } : {}), nguon: e.nguon, kenh_gui: rules.kenhGui.xac_nhan_lich ?? 'chi_oa_bo_qua', hv_id: hv, ho_ten: st.fullName, hang: hangLabel(st.licenseClass, undefined), sdt: st.phone ?? '', zalo_id: zalo?.userId ?? '', ho_so_thu: (st.data as any)?.hoSoThu === true, ...(bMoi ? { buoi_moi: bMoi } : {}), ...(bCu ? { buoi_cu: bCu } : {}), ...(await this.lyThuyetMoi(hv, e, su)) };
      if (su === 'doi' && e.moiDs?.length) await this.goTinLyThuyet(sid).catch((err) => this.log.warn(`Gỡ tin lịch lý thuyết cũ lỗi: ${String(err?.message ?? err).slice(0, 160)}`));
      const row = await this.prisma.xacNhanLich.create({ data: { maViec, studentId: sid, suKien: su, nguon: e.nguon, moiKey, cuKey, payload: payload as any, status: 'cho', nextAt: new Date() } });
      await this.send(row.id);
    }
  }

  /** Đổi lịch lý thuyết: toàn bộ buổi chưa diễn ra của lịch mới + hình thức mới, để n8n chỉ cần gửi MỘT tin. */
  private async lyThuyetMoi(hv: string, e: LichEvent, su: string): Promise<Record<string, any>> {
    if (su !== 'doi' || !e.moiDs?.length || !e.moi) return {};
    const ds = (await Promise.all(e.moiDs.map((x) => this.buoiObj(hv, x)))).filter(Boolean), kieu = (x?: SessSnap) => (x ? (x.online ? 'online' : 'truc_tiep') : '');
    return { hinh_thuc_moi: kieu(e.moi), hinh_thuc_cu: kieu(e.cu), so_buoi_con_lai: ds.length, link_hoc: e.moi.online ? e.linkHoc ?? '' : '', buoi_moi_ds: ds };
  }

  /** Một lần gửi webhook cho một dòng; chưa có địa chỉ/khóa hoặc lỗi cuối thì chuyển sang API 1. */
  async send(id: number) {
    // Giữ chỗ: chỉ một nơi (gửi ngay hoặc vòng thử lại) được gửi một dòng tại một thời điểm
    const claim = await this.prisma.xacNhanLich.updateMany({ where: { id, status: 'cho', nextAt: { lte: new Date() } }, data: { nextAt: new Date(Date.now() + timeoutMs() + 5000) } });
    if (!claim.count) return;
    const row = await this.prisma.xacNhanLich.findUnique({ where: { id } });
    if (!row) return;
    const xn = (await this.rules()).xacNhanLich, url = row.suKien === HO_SO_MOI_JOB ? xn.webhookHoSoMoi : row.suKien === KHAI_GIANG_SU_KIEN ? xn.webhookKhoa : xn.webhook, key = await this.hook.keyForSend();
    const hsm = row.suKien === HO_SO_MOI_JOB, ghiCuoi = (x: Pick<HsmGoiCuoi, 'ok' | 'httpStatus' | 'lan' | 'loi' | 'con_thu'>) => hsm ? this.settings.set(null, HSM_LAST_KEY, { luc: new Date().toISOString(), hv_id: hvIdOf(row.studentId), ho_ten: String((row.payload as any)?.ho_ten ?? ''), ...x } satisfies HsmGoiCuoi).catch(() => undefined) : undefined;
    if (!url || !key) { await ghiCuoi({ ok: false, httpStatus: 0, lan: 0, loi: !url ? 'chưa nhập địa chỉ webhook' : 'chưa nhập khóa', con_thu: false }); await this.prisma.xacNhanLich.update({ where: { id }, data: { status: 'api1', lastError: !url ? 'chưa nhập địa chỉ webhook' : 'chưa nhập khóa' } }); return; }
    // Tin chào: lịch lý thuyết lấy lại ĐÚNG LÚC GỬI (hồ sơ có thể vừa được xếp lịch)
    const body = hsm ? { ...(row.payload as any), ...lyThuyetChao((await this.theory.lichTom([row.studentId])).get(row.studentId)), da_dong_dot_1: await this.daDongDot1(row.studentId) } : row.payload;
    let ok = false, final = false, error = '', http = 0;
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-schedule-key': key }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs()), redirect: 'error' });
      ok = r.ok; http = r.status; if (!ok) { error = `n8n trả HTTP ${r.status}`; final = !hsm && r.status < 500 && r.status !== 429; }   // tin chào: 404 thường là workflow đang tắt tạm, vẫn thử lại
    } catch (err: any) { error = String(err?.name === 'TimeoutError' ? 'quá thời gian chờ' : err?.message ?? err).slice(0, 120); }
    const attempts = row.attempts + 1;
    await ghiCuoi({ ok, httpStatus: http, lan: attempts, loi: error, con_thu: !ok && attempts < MAX_TRY });
    if (ok) await this.prisma.xacNhanLich.update({ where: { id }, data: { status: 'da_gui', attempts, nextAt: null, lastError: '' } });
    else if (final || attempts >= MAX_TRY) await this.prisma.xacNhanLich.update({ where: { id }, data: { status: 'api1', attempts, nextAt: null, lastError: error } });
    else await this.prisma.xacNhanLich.update({ where: { id }, data: { attempts, nextAt: new Date(Date.now() + (hsm ? HSM_RETRY_MS() : RETRY_MS())), lastError: error } });
  }

  /** Đã đóng học phí đợt 1 chưa, cùng cách tính với API 3 (đăng ký lý thuyết): true thì học viên chọn được hình thức học ngay. */
  async daDongDot1(studentId: number): Promise<boolean> {
    const [st, a] = await Promise.all([this.prisma.student.findUnique({ where: { id: studentId }, select: { tuitionTotal: true, feeSchedule: true, data: true } }), this.prisma.payment.aggregate({ where: { studentId }, _sum: { amount: true }, _count: { _all: true } })]);
    if (!st) return false;
    const d = (st.data ?? {}) as any;
    return firstInstallmentPaid(Number(st.tuitionTotal), paidAmount(d.openingPaid, Number(a._sum.amount ?? 0), a._count._all, d.paidLegacy), Array.isArray(st.feeSchedule) ? (st.feeSchedule as any) : []);
  }

  /** Lần gọi webhook hồ sơ mới gần nhất (chưa gọi lần nào: null). */
  async hsmGoiCuoi(): Promise<HsmGoiCuoi | null> { return this.settings.get<HsmGoiCuoi>(HSM_LAST_KEY, null); }

  async retry() {
    for (const r of await this.prisma.xacNhanLich.findMany({ where: { status: 'cho', nextAt: { lte: new Date() } }, orderBy: { id: 'asc' }, take: 50, select: { id: true } })) await this.send(r.id);
  }

  /** Việc cho API 1: dòng đã hết cách gửi webhook (chưa báo qua API 2), trong 3 ngày gần nhất. */
  async api1Jobs(zaloBy: Map<number, string>, since = 0) {
    const rows = await this.prisma.xacNhanLich.findMany({ where: { status: 'api1', suKien: { notIn: ['ghep_ruoc', HO_SO_MOI_JOB, KHAI_GIANG_SU_KIEN] }, createdAt: { gte: new Date(Math.max(Date.now() - 3 * 86400e3, since)) } }, orderBy: { id: 'asc' } }), out: any[] = [];
    for (const r of rows) {
      const p: any = r.payload ?? {};
      out.push({ ma_viec: r.maViec, loai: 'xac_nhan_lich', doi_tuong: 'hoc_vien', hv_id: p.hv_id, ho_ten: p.ho_ten, sdt: p.sdt ?? '', zalo_id: zaloBy.get(r.studentId) ?? p.zalo_id ?? '', hang: p.hang ?? '', lan: 1, du_lieu: { su_kien: p.su_kien, nguon: p.nguon, ...(p.buoi_moi ? { buoi_moi: p.buoi_moi } : {}), ...(p.buoi_cu ? { buoi_cu: p.buoi_cu } : {}), ...(p.buoi_moi_ds ? { hinh_thuc_moi: p.hinh_thuc_moi, hinh_thuc_cu: p.hinh_thuc_cu, so_buoi_con_lai: p.so_buoi_con_lai, link_hoc: p.link_hoc, buoi_moi_ds: p.buoi_moi_ds } : {}) } });
    }
    return out;
  }

  /** Ghép rước DAT (W1) gửi webhook không được: đưa vào API 1 dạng việc 'ghep_ruoc' (du_lieu = nội dung webhook). */
  async api1GhepRuocJobs(zaloBy: Map<number, string>, since = 0) {
    const rows = await this.prisma.xacNhanLich.findMany({ where: { status: 'api1', suKien: 'ghep_ruoc', createdAt: { gte: new Date(Math.max(Date.now() - 3 * 86400e3, since)) } }, orderBy: { id: 'asc' } });
    return rows.map((r) => { const { request_id, ma_viec, loai, kenh_gui, hv_id, ho_ten, sdt, zalo_id, ...du } = (r.payload ?? {}) as any; return { ma_viec: r.maViec, loai: 'ghep_ruoc', doi_tuong: 'hoc_vien', hv_id, ho_ten, sdt: sdt ?? '', zalo_id: zaloBy.get(r.studentId) ?? zalo_id ?? '', lan: 1, du_lieu: du }; });
  }

  /** Zalo ID của hồ sơ mới: đã gắn thì lấy; chưa gắn thì tìm liên hệ OA chưa gắn có tin nhắn chứa đúng SĐT của hồ sơ (đúng MỘT liên hệ thì gắn luôn). */
  private async zaloForNew(st: { id: number; phone: string | null }): Promise<string | null> {
    const own = await this.prisma.zaloContact.findFirst({ where: { studentId: st.id, following: true }, orderBy: [{ lastInteractAt: 'desc' }, { id: 'desc' }], select: { userId: true } });
    if (own) return own.userId;
    const phone = localPhone(st.phone); if (!phone) return null;
    const rows = await this.prisma.zaloContact.findMany({ where: { studentId: 0, following: true, lastText: { not: null } }, orderBy: [{ lastInteractAt: 'desc' }, { id: 'desc' }], take: 300, select: { id: true, userId: true, lastText: true } });
    const hit = rows.filter((c) => keysFromText(String(c.lastText)).phones.includes(phone));
    if (hit.length !== 1) return null;
    await this.prisma.zaloContact.update({ where: { id: hit[0].id }, data: { studentId: st.id, linkedBy: 0 } });
    return hit[0].userId;
  }

  /**
   * Hồ sơ vừa tạo: gọi webhook n8n NGAY (chào + mời quan tâm OA + mời chọn hình thức lý thuyết). Mặc định TẮT (`loaiBat.ho_so_moi`).
   * Mỗi hồ sơ một lần (mã việc ho_so_moi:<hv_id>:1); không gọi khi sửa; hạng không học lý thuyết theo lịch (A, A1…) hoặc thiếu SĐT thì không gọi.
   * Webhook lỗi: gọi tối đa 3 lần, cách nhau 3 phút, hết cách thì vào API 1 với cùng ma_viec.
   */
  async handleHoSoMoi(studentId: number) {
    const rules = await this.rules(); if (!rules.loaiBat[HO_SO_MOI_JOB]) return;
    const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { id: true, fullName: true, phone: true, licenseClass: true, status: true, classId: true, courseId: true, data: true } });
    if (!st || INACTIVE_STATUSES.includes(st.status)) return;
    const cfg = await this.theory.config(); if (!cfg.enabled || !theoryLicenseOk(cfg, st.licenseClass)) return;
    const sdt = localPhone(st.phone); if (!sdt) return;
    const hv = hvIdOf(st.id), env = await this.testEnv.get(), thu = (st.data as any)?.hoSoThu === true;
    if (laHangA(st.licenseClass)) return;
    if (!(env.enabled && thu) && !(await this.testEnv.duocGuiMot(st.id))) return;   // môi trường thử: chỉ hồ sơ thử
    const maViec = `${HO_SO_MOI_JOB}:${hv}:1`;
    if (await this.prisma.xacNhanLich.findUnique({ where: { maViec }, select: { id: true } })) return;
    const [cls, course, zalo] = await Promise.all([st.classId ? this.prisma.class.findUnique({ where: { id: st.classId }, select: { name: true, data: true } }) : null, st.courseId ? this.prisma.course.findUnique({ where: { id: st.courseId }, select: { title: true } }) : null, this.zaloForNew(st)]);
    const payload = { request_id: `hsm-${hv}`, su_kien: 'ho_so_moi', job_id: maViec, ma_viec: maViec, loai: HO_SO_MOI_JOB, kenh_gui: rules.kenhGui[HO_SO_MOI_JOB] ?? 'oa_zbs', hv_id: hv, ho_ten: st.fullName, sdt, hang: hangLabel(st.licenseClass, undefined), khoa: cls?.name ?? course?.title ?? '', ...(khoaOf(cls?.data).ltOnline ? { ly_thuyet_theo_khoa: true, ngay_ly_thuyet_online: khoaOf(cls?.data).ltOnline } : { ly_thuyet_theo_khoa: false }), zalo_id: zalo ?? '', da_dong_dot_1: await this.daDongDot1(st.id), ho_so_thu: thu, tao_luc: new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 19) + '+07:00' };
    const row = await this.prisma.xacNhanLich.create({ data: { maViec, studentId: st.id, suKien: HO_SO_MOI_JOB, nguon: 'nhan_vien', payload: payload as any, status: 'cho', nextAt: new Date() } });
    await this.send(row.id);
  }

  /**
   * Tin chào của hồ sơ mới (loại ho_so_moi) là tin ĐẦU TIÊN: khi n8n chưa báo đã chào, API 1 giữ lại mọi việc khác của học viên đó
   * (học phí, tiến độ, mời lý thuyết…), trừ tin xác nhận lịch và ghép rước (trả lời thao tác của học viên).
   * Chỉ áp cho hồ sơ tạo từ `hoSoMoiTu` (hoặc từ lúc bật loại tin), hạng có học lý thuyết theo lịch và có SĐT.
   * Giữ có giới hạn: tối đa `chaoGiuNgay` ngày tính từ lúc việc chào được gửi / trả cho n8n lần đầu; hết hạn, n8n báo bỏ qua (`bo_qua`), hoặc việc chào đã bị bỏ qua thì các việc khác
   * được trả bình thường. Việc chào chưa báo xong vẫn nằm trong API 1.
   * Hồ sơ đủ điều kiện mà chưa có dòng gửi nào (tạo trước khi bật, hoặc webhook chưa nhập): việc chào được đưa vào API 1; `ghi` = true (n8n lấy việc thật) thì lưu dòng để bắt đầu tính hạn giữ.
   */
  async chaoPlan(students: { id: number; fullName: string; phone: string | null; licenseClass: string | null; createdAt: Date; classId: number | null }[], rules: { loaiBat: Record<string, boolean>; batTu: Record<string, string>; xacNhanLich: { hoSoMoiTu: string; chaoGiuNgay: number } }, zaloBy: Map<number, string>, hangOf: (s: any) => string, khoaOfStudent: (s: { classId: number | null }) => { ten: string; ltOnline: string }, opts: { ngay: string; ghi: boolean; lt: Map<number, LichLyThuyet> }): Promise<{ jobs: any[]; held: Set<number> }> {
    const held = new Set<number>(), jobs: any[] = [];
    if (!rules.loaiBat[HO_SO_MOI_JOB] || !students.length) return { jobs, held };
    const cfg = await this.theory.config(), bat = rules.batTu[HO_SO_MOI_JOB] ? Date.parse(rules.batTu[HO_SO_MOI_JOB]) : 0;
    const since = rules.xacNhanLich.hoSoMoiTu ? Date.parse(rules.xacNhanLich.hoSoMoiTu + 'T00:00:00+07:00') : bat || Date.now();
    const cand = new Set(cfg.enabled ? students.filter((s) => s.createdAt.getTime() >= since && !!localPhone(s.phone) && theoryLicenseOk(cfg, s.licenseClass)).map((s) => s.id) : []);
    const code = (id: number) => `${HO_SO_MOI_JOB}:${hvIdOf(id)}:1`, ids = students.map((s) => s.id);
    const rows = new Map((await this.prisma.xacNhanLich.findMany({ where: { suKien: HO_SO_MOI_JOB, studentId: { in: ids } }, select: { maViec: true, status: true, createdAt: true, payload: true } })).map((r) => [r.maViec, r]));
    if (!cand.size && !rows.size) return { jobs, held };
    const done = new Set((await this.prisma.n8nJob.findMany({ where: { kind: HO_SO_MOI_JOB, studentId: { in: ids }, OR: [{ ok: true }, { channel: 'bo_qua' }] }, select: { jobCode: true } })).map((j) => j.jobCode));
    const today = nowVN().date, nowMs = Date.now() + Math.max(0, daysBetween(today, opts.ngay)) * 86400e3, vn = (d: Date) => new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 19) + '+07:00';   // xem trước một ngày tới: tính hạn giữ tới ngày đó
    const env = opts.ghi ? await this.testEnv.get() : null, moi: { id: number; maViec: string; payload: any }[] = [];
    for (const s of students) {
      const c = code(s.id), r = rows.get(c); if (done.has(c) || (!r && !cand.has(s.id))) continue;
      if (r && (r.status === 'xong' || r.createdAt.getTime() < bat)) continue;   // đã xử lý / bị bỏ qua, hoặc tạo trước lúc bật lại loại tin (không gửi bù): không giữ
      if (cand.has(s.id) && nowMs - (r ? r.createdAt.getTime() : Date.now()) < rules.xacNhanLich.chaoGiuNgay * 86400e3) held.add(s.id);
      if (r && r.status !== 'api1') continue;   // đang gửi webhook, hoặc webhook đã nhận và chờ n8n báo
      const k = khoaOfStudent(s), p: any = r?.payload ?? {}, tuApi1 = !r || p.tu_api1 === true, sdt = localPhone(s.phone) || (p.sdt ?? '');
      const du = { khoa: k.ten || (p.khoa ?? ''), tao_luc: vn(s.createdAt), ly_thuyet_theo_khoa: !!k.ltOnline, ...(k.ltOnline ? { ngay_ly_thuyet_online: k.ltOnline } : {}), ...lyThuyetChao(opts.lt.get(s.id)), da_dong_dot_1: await this.daDongDot1(s.id), ...(tuApi1 ? { tu_api1: true } : {}) };
      jobs.push({ ma_viec: c, loai: HO_SO_MOI_JOB, doi_tuong: 'hoc_vien', hv_id: hvIdOf(s.id), ho_ten: s.fullName, sdt, zalo_id: zaloBy.get(s.id) ?? p.zalo_id ?? '', hang: hangOf(s), lan: 1, du_lieu: { ...du, lay_luc: vn(new Date()) } });
      if (!r && env && opts.ngay === today && testAllowsHv(env, hvIdOf(s.id))) moi.push({ id: s.id, maViec: c, payload: { hv_id: hvIdOf(s.id), ho_ten: s.fullName, sdt, tu_api1: true } });
    }
    if (moi.length) await this.prisma.xacNhanLich.createMany({ data: moi.map((x) => ({ maViec: x.maViec, studentId: x.id, suKien: HO_SO_MOI_JOB, nguon: 'api1', payload: x.payload, status: 'api1' })), skipDuplicates: true });
    return { jobs, held };
  }

  /** n8n báo kết quả (API 2): xong, không trả lại nữa. */
  async markDone(maViec: string) { await this.prisma.xacNhanLich.updateMany({ where: { maViec }, data: { status: 'xong' } }); }
  /** n8n báo gửi tin chào KHÔNG được (ok: false): đưa vào API 1 để gửi lại ở lượt lấy việc sau. */
  async traLaiApi1(maViec: string) { await this.prisma.xacNhanLich.updateMany({ where: { maViec, status: { not: 'xong' } }, data: { status: 'api1', nextAt: null } }); }

  /** Khóa buổi ("yyyy-mm-dd HH:MM") đã có tin xác nhận của từng học viên trong `days` ngày gần nhất: không đưa thêm tin cùng buổi vào `thong_bao`. */
  async keysOf(studentIds: number[], days = 3): Promise<Map<number, Set<string>>> {
    const out = new Map<number, Set<string>>();
    if (!studentIds.length) return out;
    for (const r of await this.prisma.xacNhanLich.findMany({ where: { studentId: { in: studentIds }, createdAt: { gte: new Date(Date.now() - days * 86400e3) } }, select: { studentId: true, moiKey: true, cuKey: true } })) {
      const s = out.get(r.studentId) ?? new Set<string>(); for (const k of [r.moiKey, r.cuKey]) if (k) s.add(k); out.set(r.studentId, s);
    }
    return out;
  }
}
