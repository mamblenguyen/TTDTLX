import { lessonEndsOf } from '../sessions/pickup-info';
import { DAT_CAT, ganDiemDen, ruocCfg } from '../common/diem-den';
import { tinhOf } from '../common/ghep-ruoc';
import { Body, Controller, Get, HttpException, Injectable, Post, Query, Res, UseGuards } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CAU_CHUA_DOI_CHIEU, freshGoc } from '../common/sheet-goc';
import { Public } from '../auth/decorators';
import { AuthUser } from '../auth/access';
import { AuditService } from '../common/audit.service';
import { NotifyService } from '../common/notify.service';
import { SessionsService } from '../sessions/sessions.service';
import { SanThoPublicService } from '../booking/san-tho-public.service';
import { TestEnvService } from '../common/test-env.service';
import { testAllowsHv } from '../common/test-env';
import { ACTIVE_FOR_TRAINING } from '../common/constants';
import { BUOI_CODE_RE, BuoiLoai, buoiCode, buoiLoai } from '../common/n8n-jobs';
import { hvIdOf, parseHvId } from '../common/n8n-api';
import { addDays, dateToDb, dbToDate, nowVN } from '../common/time';
import { kickSheetSync } from '../common/sheet-kick';
import { SessSnap, emitLich, snapOf } from '../common/lich-bus';
import { makeSanThoToken } from '../common/san-tho-link';
import { jwtSecret } from '../auth/auth.service';
import { N8nApiService, N8nKeyGuard, err } from './n8n-api.service';
import { N8nExtraService } from './n8n-extra.service';

const TEN_LOAI: Record<BuoiLoai, string> = { lt_online: 'Lý thuyết online', lt_truc_tiep: 'Lý thuyết trực tiếp', san_tho: 'Sân thô', dat: 'DAT', sa_hinh: 'Sa hình', cam_ung: 'Cảm ứng', thi: 'Thi' };
const PREFIX_LOAI: Record<string, BuoiLoai[]> = { lt: ['lt_online', 'lt_truc_tiep'], st: ['san_tho'], dat: ['dat'], sh: ['sa_hinh'], cu: ['cam_ung'], thi: ['thi'] };
const LINK_CAT: Partial<Record<BuoiLoai, string>> = { dat: 'duong_truong', san_tho: 'san_tho', sa_hinh: 'sa_hinh', cam_ung: 'sa_hinh' };
/** Mục thực hành (khóa của booking.items) được mở lại khi học viên đổi buổi loại này. */
const LINK_ITEMS: Partial<Record<BuoiLoai, string[]>> = { dat: ['duong_truong'], san_tho: ['san_tho'], sa_hinh: ['sa_hinh'], cam_ung: ['sa_hinh', 'cam_ung'] };
const LIEN_HE = 'Quý học viên vui lòng liên hệ Trung tâm.';
/** API A/B: loại buổi n8n gửi → hạng mục đặt lịch (cảm ứng do trung tâm xếp, không tự đặt). */
const API_CAT: Record<string, string> = { san_tho: 'san_tho', sa_hinh: 'sa_hinh', dat: 'duong_truong' };
const SLOT_PREFIX: Record<string, string> = { san_tho: 'st', sa_hinh: 'sh', duong_truong: 'dat' };
const PREFIX_CAT: Record<string, string> = { st: 'san_tho', sh: 'sa_hinh', dat: 'duong_truong' };
const CAT_LOAI: Record<string, BuoiLoai> = { san_tho: 'san_tho', sa_hinh: 'sa_hinh', duong_truong: 'dat' };
const KHUNG = ['sang', 'chieu', 'toi'];
/** Mã khối giờ còn trống: <st|sh|dat>-<yyyymmdd>-<sang|chieu|toi>. */
const SLOT_ID_RE = /^(st|sh|dat)-(\d{8})-(sang|chieu|toi)$/;
const isoD = (x: string) => `${x.slice(0, 4)}-${x.slice(4, 6)}-${x.slice(6)}`;
const msgOf = (e: unknown) => (e instanceof HttpException ? String((e.getResponse() as any)?.message ?? e.message) : String((e as any)?.message ?? e));
const SYS: AuthUser = { accountId: 0, role: 'admin', entityId: 0, name: 'Học viên tự hủy qua Zalo', username: 'n8n', superAdmin: false, modulePermissions: null };
const vnTs = (date: string, hm: string) => Date.parse(`${date}T${hm}:00+07:00`);
const vnIso = (ts: number) => new Date(ts + 7 * 3600e3).toISOString().slice(0, 19) + '+07:00';
const dmy = (d: string) => d.split('-').reverse().join('/');

/**
 * Học viên tự hủy buổi qua Zalo (n8n gọi, BE chỉ xử lý logic): L1 tra học viên và buổi sắp tới, L2 hủy một buổi.
 * Luôn tắt cho tới khi quản trị bật `tuHuyDoi.bat` ở CMS; `chiHoSo` giới hạn hồ sơ thử.
 */
@Injectable()
export class N8nTuHuyService {
  constructor(private prisma: PrismaService, private api: N8nApiService, private sessions: SessionsService, private sanTho: SanThoPublicService, private notify: NotifyService, private audit: AuditService, private testEnv: TestEnvService, private extra: N8nExtraService) {}

  private async conLai(studentId: number, r: { soLanHuy: number; soLanDoi: number }) {
    const g = await this.prisma.studentSelfAction.groupBy({ by: ['action'], where: { studentId }, _count: { _all: true } }), n = (a: string) => g.find((x) => x.action === a)?._count._all ?? 0;
    return { huy: Math.max(0, r.soLanHuy - n('huy')), doi: Math.max(0, r.soLanDoi - n('doi')) };
  }

  private inScope(r: { bat: boolean; chiHoSo: string }, hv: string) {
    const only = r.chiHoSo.split(',').filter(Boolean);
    return r.bat && (!only.length || only.includes(hv.toLowerCase()));
  }

  /** Lý do không được hủy (rỗng = được hủy). */
  private lyDoKhongHuy(r: { bat: boolean; chiHoSo: string; loaiDuocHuy: string[]; huyTruocGio: number }, o: { hv: string; verified: boolean; loai: BuoiLoai; start: number; attended: boolean; conHuy: number }, verb = 'hủy'): string {
    if (!this.inScope(r, o.hv)) return `Tính năng tự ${verb} lịch chưa áp dụng. ${LIEN_HE}`;
    if (!o.verified) return `Trung tâm cần xác minh tài khoản Zalo của Quý học viên trước khi hủy hoặc đổi lịch. ${LIEN_HE}`;
    if (!r.loaiDuocHuy.includes(o.loai)) return o.loai === 'thi' ? `Buổi thi không tự ${verb} được. ${LIEN_HE}` : `Loại buổi này không tự ${verb} được. ${LIEN_HE}`;
    if (o.attended || o.start <= Date.now()) return `Buổi này đã diễn ra. ${LIEN_HE}`;
    if (Date.now() > o.start - r.huyTruocGio * 3600e3) return `Đã quá hạn ${verb} (cần ${verb} trước giờ bắt đầu ít nhất ${r.huyTruocGio} giờ). ${LIEN_HE}`;
    if (o.conHuy <= 0) return `Quý học viên đã dùng hết lượt tự ${verb} trong khóa. ${LIEN_HE}`;
    return '';
  }

  /** Học viên theo Zalo ID đã gắn hoặc SĐT. `moiTrangThai`: tra cứu bằng hv_id (chỉ đọc) thì nhận cả hồ sơ mới tiếp nhận. `verified`: Zalo ID đã gắn ĐÚNG với hồ sơ (điều kiện để được tự hủy). */
  private async resolve(q: { zalo_id?: unknown; sdt?: unknown; hv_id?: unknown }, moiTrangThai = false) {
    const zalo = String(q.zalo_id ?? '').trim(), sdt = String(q.sdt ?? '').trim(), hv = String(q.hv_id ?? '').trim();
    if (!zalo && !sdt && !hv) throw err(400, 'du_lieu_sai', 'Cần zalo_id, sdt hoặc hv_id.');
    if (zalo && !/^\d{5,30}$/.test(zalo)) throw err(400, 'du_lieu_sai', 'zalo_id phải là dãy số.');
    const contact = zalo ? await this.prisma.zaloContact.findUnique({ where: { userId: zalo } }) : null;
    let st = null as Awaited<ReturnType<N8nApiService['student']>> | null;
    if (hv) st = await this.api.student(hv, '');
    else if (contact?.studentId) st = await this.prisma.student.findUnique({ where: { id: contact.studentId } });
    if (!st && sdt) st = await this.api.student(undefined, sdt);
    if (!st) throw err(404, 'khong_thay_hoc_vien', 'Không tìm thấy học viên.');
    if (moiTrangThai ? st.status === 'Lưu trữ' : !ACTIVE_FOR_TRAINING.includes(st.status)) throw err(404, 'khong_thay_hoc_vien', 'Không tìm thấy học viên đang học.');
    const env = await this.testEnv.get();
    if (!testAllowsHv(env, hvIdOf(st.id))) throw err(404, 'khong_thay_hoc_vien', 'Không tìm thấy học viên.');
    return { st, verified: !!contact && contact.studentId === st.id };
  }

  /** L1: học viên và các buổi trong 14 ngày tới. */
  async tra(q: { zalo_id?: unknown; sdt?: unknown; hv_id?: unknown }) {
    const { st, verified } = await this.resolve(q, !!String(q.hv_id ?? '').trim()), rules = (await this.api.rules()).tuHuyDoi, hv = hvIdOf(st.id);
    const conLai = await this.conLai(st.id, rules), today = nowVN().date, to = addDays(today, 14);
    const sessions = await this.prisma.session.findMany({
      where: {
        date: { gte: dateToDb(today), lte: dateToDb(to) }, type: { in: ['Lý thuyết', 'Thực hành', 'Mô phỏng', 'Thi'] },
        AND: [{ OR: [{ studentId: st.id }, { participants: { some: { studentId: st.id, kind: { in: ['participant', 'guest'] } } } }, ...(st.classId ? [{ classId: st.classId, studentId: null, type: 'Lý thuyết', participants: { none: { kind: 'participant' } } }] : [])] }, { participants: { none: { studentId: st.id, kind: 'excluded' } } }],
      },
      include: { teacher: { select: { fullName: true } }, vehicle: { select: { plateNumber: true } }, class: { select: { location: true } }, attendance: { select: { id: true } } }, orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
    });
    const buoi: any[] = [], leBy = await lessonEndsOf(this.prisma, sessions.filter((s) => s.category === 'duong_truong'));   // buổi DAT có rước: giờ học thật
    for (const s of sessions) {
      const online = String((s.data as any)?.mode ?? '') === 'online', loai = buoiLoai(s, online), ngay = dbToDate(s.date);
      if (!loai) continue;
      const start = vnTs(ngay, s.startTime);
      if (start <= Date.now()) continue;
      const o = { hv, verified, loai, start, attended: s.attendance.length > 0 }, ly = this.lyDoKhongHuy(rules, { ...o, conHuy: conLai.huy }), lyDoi = this.lyDoKhongHuy(rules, { ...o, conHuy: conLai.doi }, 'đổi');
      buoi.push({ ma_buoi: buoiCode(loai, hv, ngay, s.startTime), loai, ten_loai: TEN_LOAI[loai], ngay, bat_dau: s.startTime, ket_thuc: leBy.get(s.id)?.ket_thuc ?? s.endTime, dia_diem: s.location || s.class?.location || '', giao_vien: s.teacher?.fullName ?? '', xe: s.vehicle?.plateNumber ?? '',
        duoc_huy: !ly, duoc_doi: !lyDoi, han_huy: vnIso(start - rules.huyTruocGio * 3600e3), ly_do_khong: ly, ly_do_khong_doi: lyDoi });
    }
    const exams = await this.prisma.examSession.findMany({ where: { examDate: { gte: dateToDb(today), lte: dateToDb(to) } }, orderBy: { examDate: 'asc' } });
    for (const e of exams) {
      const d: any = e.data ?? {};
      if (!(Array.isArray(d.hoc_vien_ids) ? d.hoc_vien_ids : []).includes(st.id)) continue;
      const ngay = dbToDate(e.examDate), gio = /^\d{2}:\d{2}$/.test(String(d.gio ?? '')) ? String(d.gio) : '00:00';
      if (vnTs(ngay, gio) <= Date.now()) continue;
      buoi.push({ ma_buoi: buoiCode('thi', hv, ngay, gio), loai: 'thi', ten_loai: TEN_LOAI.thi, ngay, bat_dau: gio === '00:00' ? '' : gio, ket_thuc: '', dia_diem: e.location ?? '', giao_vien: '', xe: '', duoc_huy: false, duoc_doi: false, han_huy: '', ly_do_khong: `Buổi thi không tự hủy được. ${LIEN_HE}`, ly_do_khong_doi: `Buổi thi không tự đổi được. ${LIEN_HE}` });
    }
    buoi.sort((a, b) => `${a.ngay} ${a.bat_dau}`.localeCompare(`${b.ngay} ${b.bat_dau}`));
    return { hv_id: hv, ho_ten: st.fullName, hang: st.licenseClass ?? '', ho_so_thu: (await this.extra.thuIds()).has(st.id), da_xac_thuc_zalo: verified, tinh_nang_bat: this.inScope(rules, hv), con_lai: conLai, buoi };
  }

  /** L2: hủy một buổi theo quy tắc. Buổi nhóm chỉ bỏ học viên này, giữ người còn lại. */
  async huy(b: any) { return this.xuLy('huy', b); }
  async doi(b: any) { return this.xuLy('doi', b); }

  /** Ghi mốc "mở link chọn lại" vào hồ sơ: các mục thực hành của loại buổi vừa đổi không bị quy tắc điều kiện khóa tới hết ngày `den`. */
  private async moLinkDoi(studentId: number, loai: BuoiLoai, ngay: number, cu: SessSnap) {
    const s = await this.prisma.student.findUnique({ where: { id: studentId }, select: { data: true } }), d: any = s?.data && typeof s.data === 'object' ? { ...(s.data as any) } : {}, den = addDays(nowVN().date, ngay), cur: Record<string, string> = {};
    for (const [k, v] of Object.entries(d.doiBuoi ?? {})) if (String(v) >= nowVN().date) cur[k] = String(v);   // bỏ mốc đã hết hạn
    for (const k of LINK_ITEMS[loai] ?? []) cur[k] = den;
    d.doiBuoi = cur;
    // Nhớ buổi cũ: khi học viên chọn xong buổi mới trên link, tin xác nhận gom thành một tin "đổi từ … sang …"
    const cho: Record<string, any> = {}; for (const [k, v] of Object.entries(d.doiCho ?? {})) if (String((v as any)?.den) >= nowVN().date) cho[k] = v;
    cho[loai] = { den, cu }; d.doiCho = cho;
    await this.prisma.student.update({ where: { id: studentId }, data: { data: d } });
  }

  /** Còn khung giờ trống cùng loại trong `doiTrongNgay` ngày tới (tối đa theo số ngày link cho đăng ký trước) không. */
  private async coLichTrong(studentId: number, loai: BuoiLoai, ngay: number): Promise<boolean> {
    const cat = LINK_CAT[loai]; if (!cat) return false;
    try {
      const today = nowVN().date, r = await this.sanTho.days(makeSanThoToken(studentId, jwtSecret()).token, cat, today, addDays(today, ngay));
      return r.days.some((d: any) => d.items.length > 0);
    } catch { return false; }
  }

  /** Tìm và kiểm tra buổi học viên muốn hủy / đổi (L2, L3, API B): đúng học viên, đúng loại được tự hủy/đổi, hạn giờ, số lượt. */
  private async timBuoi(act: 'huy' | 'doi', b: any) {
    const verb = act === 'huy' ? 'hủy' : 'đổi', rules = (await this.api.rules()).tuHuyDoi;
    const code = String(b?.ma_buoi ?? '').trim(), m = BUOI_CODE_RE.exec(code);
    if (!m) throw err(400, 'du_lieu_sai', 'ma_buoi không hợp lệ.');
    if (!String(b?.hv_id ?? '').trim()) throw err(400, 'du_lieu_sai', 'Cần hv_id.');
    const { st, verified } = await this.resolve({ hv_id: b.hv_id, zalo_id: b.zalo_id }), hv = hvIdOf(st.id);
    if (!this.inScope(rules, hv)) throw err(409, 'tinh_nang_tat', `Tính năng tự ${verb} lịch chưa áp dụng. ${LIEN_HE}`);
    if (!verified) throw err(409, 'chua_xac_thuc', `Trung tâm cần xác minh tài khoản Zalo của Quý học viên trước khi hủy hoặc đổi lịch. ${LIEN_HE}`);
    if (m[2] !== hv) throw err(404, 'khong_thay_buoi', 'Không tìm thấy buổi học này của Quý học viên.');
    const loaiOk = PREFIX_LOAI[m[1]];
    if (!loaiOk.some((l) => rules.loaiDuocHuy.includes(l))) throw err(409, 'loai_khong_duoc_huy', m[1] === 'thi' ? `Buổi thi không tự ${verb} được. ${LIEN_HE}` : `Loại buổi này không tự ${verb} được. ${LIEN_HE}`);
    const ngay = `${m[3].slice(0, 4)}-${m[3].slice(4, 6)}-${m[3].slice(6)}`, gio = `${m[4].slice(0, 2)}:${m[4].slice(2)}`;
    const found = (await this.prisma.session.findMany({ where: { date: dateToDb(ngay), startTime: gio, OR: [{ studentId: st.id }, { participants: { some: { studentId: st.id, kind: 'participant' } } }] }, include: { attendance: { select: { id: true } }, participants: true, teacher: { select: { fullName: true } } } }))
      .find((s) => { const l = buoiLoai(s, String((s.data as any)?.mode ?? '') === 'online'); return !!l && loaiOk.includes(l); });
    if (!found) {
      if (await this.prisma.studentSelfAction.findFirst({ where: { studentId: st.id, maBuoi: code } })) throw err(409, 'da_huy', 'Buổi này đã được hủy trước đó.');
      throw err(404, 'khong_thay_buoi', 'Không tìm thấy buổi học này của Quý học viên.');
    }
    const loai = buoiLoai(found, String((found.data as any)?.mode ?? '') === 'online')!, conLai = await this.conLai(st.id, rules);
    const conAct = conLai[act], ly = this.lyDoKhongHuy(rules, { hv, verified, loai, start: vnTs(ngay, gio), attended: found.attendance.length > 0, conHuy: conAct }, verb);
    if (ly) {
      const codeErr = !rules.loaiDuocHuy.includes(loai) ? 'loai_khong_duoc_huy' : found.attendance.length || vnTs(ngay, gio) <= Date.now() ? 'da_dien_ra' : conAct <= 0 ? 'het_luot' : 'qua_han_huy';
      throw err(409, codeErr, ly);
    }
    return { verb, rules, code, st, verified, hv, loai, ngay, gio, found };
  }

  /** Bỏ học viên khỏi buổi cũ (buổi nhóm giữ người còn lại), ghi lượt, rút đề nghị liên quan, nhật ký, báo giáo viên, ghi sheet. */
  private async boBuoi(act: 'huy' | 'doi', o: Awaited<ReturnType<N8nTuHuyService['timBuoi']>>, b: any, reason: string, gvMsg?: string) {
    const { verb, code, st, loai, ngay, gio, found } = o;
    let rec;
    try { rec = await this.prisma.studentSelfAction.create({ data: { studentId: st.id, action: act, maBuoi: code, loai, buoiDate: dateToDb(ngay), buoiStart: gio, reason, requestId: String(b?.request_id ?? '').slice(0, 100), source: String(b?.nguon ?? 'zalo').slice(0, 20) } }); }
    catch { throw err(409, 'da_huy', 'Buổi này đã được hủy trước đó.'); }
    let con = 0;
    try {
      con = await this.sessions.withLock(async (tx) => {
        const cur = await tx.session.findUnique({ where: { id: found.id }, include: { participants: true } });
        if (!cur) throw err(404, 'khong_thay_buoi', 'Không tìm thấy buổi học này của Quý học viên.');
        if (await tx.attendance.count({ where: { sessionId: cur.id } })) throw err(409, 'da_dien_ra', `Buổi này đã diễn ra. ${LIEN_HE}`);
        const members = [...new Set<number>([...(cur.studentId ? [cur.studentId] : []), ...cur.participants.filter((p: any) => p.kind === 'participant').map((p: any) => p.studentId)])];
        if (!members.includes(st.id)) throw err(404, 'khong_thay_buoi', 'Không tìm thấy buổi học này của Quý học viên.');
        const others = members.filter((x) => x !== st.id);
        if (!others.length) { await tx.session.delete({ where: { id: cur.id } }); return 0; }
        // Buổi nhóm: chỉ bỏ học viên này, người còn lại giữ nguyên buổi
        await tx.sessionParticipant.deleteMany({ where: { sessionId: cur.id, studentId: st.id } });
        const history = [...(Array.isArray(cur.history) ? (cur.history as any[]) : []), { at: new Date().toISOString(), event: `Học viên ${st.fullName} tự ${verb} qua Zalo` }];
        await tx.session.update({ where: { id: cur.id }, data: { ...(cur.studentId === st.id ? { studentId: null } : {}), history: history as any } });
        if (cur.category === DAT_CAT) await ganDiemDen(tx, { ids: [cur.id] });   // người thứ nhất rời buổi: điểm đến theo người còn lại
        return others.length;
      });
    } catch (e) { await this.prisma.studentSelfAction.delete({ where: { id: rec.id } }).catch(() => undefined); throw e; }
    // Đề nghị liên kết (buổi tự xếp qua link / đề nghị đổi giờ đang chờ) được rút để lịch nhất quán
    const when = new Date().toISOString();
    for (const r of await this.prisma.request.findMany({ where: { studentId: st.id, OR: [{ makeupSessionId: found.id, requestType: 'booking', status: 'approved' }, { requestType: 'reschedule', status: 'pending' }] } })) {
      const p: any = r.proposedData ?? {};
      if (r.requestType === 'reschedule' && p.source_session_id !== found.id) continue;
      await this.prisma.request.update({ where: { id: r.id }, data: { status: 'withdrawn', proposedData: { ...p, history: [...(Array.isArray(p.history) ? p.history : []), { at: when, event: `Học viên tự ${verb} qua Zalo` }] } } });
    }
    const label = `${TEN_LOAI[loai]} ${found.startTime}–${found.endTime} ngày ${dmy(ngay)}`;
    await this.audit.log(SYS, 'delete', 'lich-hoc', found.id, `Học viên ${st.fullName} tự ${verb} qua Zalo: ${label}${reason ? ` (${reason})` : ''}`).catch(() => undefined);
    if (found.teacherId) await this.notify.send('giao_vien', found.teacherId, 'schedule', `Học viên tự ${verb} buổi`, gvMsg ?? `${st.fullName} đã tự ${act === 'huy' ? 'hủy' : 'đổi lịch (hủy buổi này để chọn buổi mới)'} ${label}${con ? ` (buổi còn ${con} học viên)` : ''}.${reason ? ` Lý do: ${reason}.` : ''}`, `tu-huy-${rec.id}`).catch(() => false);
    kickSheetSync();
    emitLich({ suKien: 'huy', studentIds: [st.id], nguon: 'zalo', cu: snapOf(found) });   // gỡ tin lịch cũ của buổi này khỏi hàng đợi (không gửi webhook: n8n đã trả lời học viên)
    return { label };
  }

  /**
   * API A: các khối giờ còn trống (Sáng / Chiều / Tối) học viên được chọn, theo đúng luật trang chọn lịch.
   * Có `ma_buoi_doi` (+ `zalo_id`): kiểm tra luôn quyền đổi buổi đó (hạn đổi, số lượt) và không tính buổi đó vào số buổi đã xếp.
   */
  async buoiTrong(q: any) {
    const loai = String(q?.loai ?? ''), tu = String(q?.tu_ngay ?? ''), den = String(q?.den_ngay ?? '') || tu, khung = String(q?.khung ?? '');
    if (!String(q?.hv_id ?? '').trim()) throw err(400, 'du_lieu_sai', 'Cần hv_id.');
    if (!['san_tho', 'sa_hinh', 'cam_ung', 'dat'].includes(loai)) throw err(400, 'du_lieu_sai', 'loai chỉ nhận san_tho, sa_hinh, cam_ung hoặc dat.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tu) || !/^\d{4}-\d{2}-\d{2}$/.test(den) || den < tu) throw err(400, 'du_lieu_sai', 'tu_ngay, den_ngay phải có dạng YYYY-MM-DD và den_ngay không trước tu_ngay.');
    if (den > addDays(tu, 9)) throw err(400, 'du_lieu_sai', 'Chỉ tìm tối đa 10 ngày một lần.');
    if (khung && !KHUNG.includes(khung)) throw err(400, 'du_lieu_sai', 'khung chỉ nhận sang, chieu hoặc toi.');
    const { st } = await this.resolve({ hv_id: q.hv_id }), hv = hvIdOf(st.id), rules = (await this.api.rules()).tuHuyDoi;
    const base = { ok: true, hv_id: hv, loai, con_lai_doi: (await this.conLai(st.id, rules)).doi, buoi_trong: [] as any[], ngay_gan_nhat_con_trong: [] as string[] };
    const no = (ly: string) => ({ ...base, duoc_chon: false, ly_do_khong: ly });
    if (loai === 'cam_ung') return no(`Buổi cảm ứng do Trung tâm xếp lịch. ${LIEN_HE}`);
    const cat = API_CAT[loai];
    let exclude = 0, doiTu = '';
    if (String(q?.ma_buoi_doi ?? '').trim()) {
      try { const o = await this.timBuoi('doi', { ma_buoi: q.ma_buoi_doi, hv_id: q.hv_id, zalo_id: q.zalo_id }); if (LINK_CAT[o.loai] !== cat) return no('Buổi muốn đổi khác loại với buổi cần tìm.'); exclude = o.found.id; doiTu = o.ngay; }
      catch (e) { return no(msgOf(e)); }
    }
    const why = await this.sanTho.n8nIneligible(st.id, cat, { excludeSessionId: exclude, allowCat: exclude ? cat : undefined });
    if (why) return no(why);
    if (!(await freshGoc(60_000))) return no(CAU_CHUA_DOI_CHIEU);   // không đối chiếu được lịch thầy/xe: trả câu lý do như các trường hợp khác, không phải lỗi 400
    const r = await this.sanTho.n8nFreeBlocks(st.id, cat, tu, den, khung, exclude, doiTu);
    const dc = r.window.week ? { tuan_tu: r.window.from, tuan_den: r.window.until, so_buoi_toi_da_tuan: r.window.week.soBuoi } : {};
    const buoi = r.items.map((x: any) => ({ ma_slot: `${SLOT_PREFIX[cat]}-${x.ngay.replace(/-/g, '')}-${x.khung}`, ngay: x.ngay, khung: x.khung, bat_dau: x.bat_dau, ket_thuc: x.ket_thuc, giao_vien: x.giao_vien, xe: x.xe, con_cho: x.phuong_an, ghep_nhom: x.ghep_nhom, ...(x.diem_den ? { diem_den: x.diem_den, lech_diem_den: x.lech_diem_den } : {}) }));
    { const f = await this.sanTho.coXeFor(st.id, cat, buoi.map((b: any) => ({ date: b.ngay, start: b.bat_dau, end: b.ket_thuc }))); if (f) buoi.forEach((b: any, k: number) => { b.co_xe_dua_don = f[k]; }); }   // học viên tỉnh: khung có xe đưa đón 2 chiều
    /* Ngày gần nhất còn trống (tối đa 3) trong khoảng được chọn, bỏ các ngày đã hỏi: ưu tiên sau ngày hỏi, rồi tới các ngày trước đó (gần nhất trước).
       Ngày hỏi nằm ngoài khoảng (trước hoặc sau) vẫn gợi ý được các ngày trong khoảng. Có lọc khung thì ngày đã hỏi còn khung khác cũng được gợi ý. */
    const gan: string[] = [];
    if (!buoi.length) {
      const cung: string[] = [], sau: string[] = [], truoc: string[] = [];   // cung: ngày đã hỏi nhưng chỉ lọc theo khung → các khung khác trong ngày đó vẫn gợi ý được
      for (let d = r.window.from; d <= r.window.until; d = addDays(d, 1)) if (d > den) sau.push(d); else if (d < tu) truoc.unshift(d); else if (khung) cung.push(d);
      for (const d of [...cung, ...sau, ...truoc]) {
        if (gan.length >= 3) break;
        if ((await this.sanTho.n8nFreeBlocks(st.id, cat, d, d, '', exclude, doiTu)).items.length) gan.push(d);
      }
      gan.sort();
    }
    const ly = buoi.length ? '' : r.from > r.until ? `Chỉ chọn được lịch từ ${dmy(r.window.from)} đến ${dmy(r.window.until)}.` : '';
    // Mọi tuần trong khoảng hỏi đều đã đủ buổi và không còn ngày nào khác: báo rõ lý do
    if (!buoi.length && !gan.length && r.tuanDu.length && r.window.week) {
      const w0 = r.tuanDu[0], ten = TEN_LOAI[CAT_LOAI[cat]].toLowerCase();
      return { ...base, ...dc, duoc_chon: false, ma_ly_do: 'tuan_du', ly_do_khong: `Tuần ${dmy(w0)} – ${dmy(addDays(w0, 6))} Quý học viên đã có đủ ${r.window.week.soBuoi} buổi ${ten} (mỗi tuần tối đa ${r.window.week.soBuoi} buổi).` };
    }
    if (!buoi.length && r.from > r.until) return { ...base, ...dc, duoc_chon: false, ma_ly_do: 'ngoai_khoang', ly_do_khong: ly, ngay_gan_nhat_con_trong: gan };   // ngày hỏi nằm ngoài khoảng được chọn
    return { ...base, duoc_chon: true, ly_do_khong: ly, ...dc, buoi_trong: buoi, ngay_gan_nhat_con_trong: gan };
  }

  /**
   * API B: đổi buổi cũ sang một khối giờ, hoặc đặt thêm buổi (không có ma_buoi_cu). NGUYÊN KHỐI: đặt được buổi mới (xếp luôn) mới bỏ buổi cũ;
   * đặt lỗi thì giữ buổi cũ. Tính 1 lượt đổi. Không gửi webhook xác nhận (n8n nhắn kết quả).
   */
  async doiDat(b: any) {
    const slotId = String(b?.ma_slot_moi ?? '').trim(), m = SLOT_ID_RE.exec(slotId);
    if (!String(b?.hv_id ?? '').trim()) throw err(400, 'du_lieu_sai', 'Cần hv_id.');
    if (!m) throw err(400, 'du_lieu_sai', 'ma_slot_moi không hợp lệ (dạng st-20261229-chieu).');
    const cat = PREFIX_CAT[m[1]], date = isoD(m[2]), part = m[3], cu = String(b?.ma_buoi_cu ?? '').trim();
    const fail = (ma_loi: string, ly_do: string) => ({ ok: false, ma_loi, ly_do });
    let o: Awaited<ReturnType<N8nTuHuyService['timBuoi']>> | null = null, st: any;
    if (cu) {
      try { o = await this.timBuoi('doi', { ma_buoi: cu, hv_id: b.hv_id, zalo_id: b.zalo_id }); }
      catch (e) { const c = String((e as any)?.getResponse?.()?.code ?? ''), msg = msgOf(e); return fail(c === 'het_luot' ? 'het_luot_doi' : c === 'qua_han_huy' || c === 'da_dien_ra' ? 'qua_han_doi' : c === 'khong_thay_buoi' || c === 'du_lieu_sai' || c === 'da_huy' ? 'khong_tim_thay' : c || 'khong_duoc_chon', msg); }
      if (LINK_CAT[o.loai] !== cat) return fail('khong_duoc_chon', 'Buổi mới phải cùng loại với buổi muốn đổi.');
      st = o.st;
    } else {
      const r = await this.resolve({ hv_id: b.hv_id, zalo_id: b.zalo_id }), rules = (await this.api.rules()).tuHuyDoi;
      if (!this.inScope(rules, hvIdOf(r.st.id))) return fail('khong_duoc_chon', `Tính năng đặt lịch qua tin nhắn chưa áp dụng. ${LIEN_HE}`);
      if (!r.verified) return fail('khong_duoc_chon', `Trung tâm cần xác minh tài khoản Zalo của Quý học viên trước khi đặt lịch. ${LIEN_HE}`);
      st = r.st;
    }
    const exclude = o?.found.id ?? 0;
    let placed: any;
    try { placed = await this.sanTho.n8nPlace(st.id, cat, date, part, { excludeSessionId: exclude, allowCat: o ? cat : undefined, doiTu: o?.ngay }); }
    catch (e) { const msg = msgOf(e); return fail(/hết chỗ|không còn trống|vừa/i.test(msg) ? 'het_cho' : /trùng/i.test(msg) ? 'trung_lich' : 'khong_duoc_chon', msg); }
    const sess = placed.sessionId ? await this.prisma.session.findUnique({ where: { id: placed.sessionId }, include: { teacher: { select: { fullName: true } }, vehicle: { select: { plateNumber: true } }, class: { select: { location: true } } } }) : null;
    const hv = hvIdOf(st.id), loai = CAT_LOAI[cat];
    if (o) {
      const moi = `${TEN_LOAI[loai]} ${placed.start}–${placed.end} ngày ${dmy(date)}`;
      try { await this.boBuoi('doi', o, b, 'Đổi qua tin nhắn Zalo', `${st.fullName} đã đổi buổi ${TEN_LOAI[o.loai]} ${o.found.startTime}–${o.found.endTime} ngày ${dmy(o.ngay)} sang ${moi} (qua tin nhắn Zalo).`); }
      catch (e) {   // không bỏ được buổi cũ (vừa điểm danh…): gỡ buổi mới, giữ nguyên buổi cũ
        if (sess) await this.goHocVien(sess.id, st.id).catch(() => undefined);
        return fail('khong_duoc_chon', msgOf(e));
      }
    }
    const rules = (await this.api.rules()).tuHuyDoi, con = await this.conLai(st.id, rules);
    return {
      ok: true, ket_qua: o ? 'da_doi' : 'da_dat', ma_buoi_cu: cu || undefined,
      buoi_moi: { ma_buoi: buoiCode(loai, hv, date, placed.start), loai: cat === 'duong_truong' ? 'dat' : cat, ngay: date, bat_dau: placed.start, ket_thuc: placed.end, giao_vien: placed.teacher, xe: placed.vehicle, dia_diem: sess?.location || sess?.class?.location || '', hoc_cung: placed.members > 1 ? placed.members - 1 : 0, ...(sess?.category === DAT_CAT ? { diem_den: tinhOf(sess.destination, await ruocCfg(this.prisma)) } : {}) },
      con_lai_doi: con.doi, con_lai_huy: con.huy,
      ruoc_canh_bao: await this.sanTho.ruocCanhBao(st.id, cat, date, placed.start ?? null, placed.end ?? null),   // học viên tỉnh: ngày mới đã có xe rước chưa (không chặn)
    };
  }

  /** Gỡ học viên khỏi một buổi (hoàn tác buổi vừa xếp khi đổi không trọn). */
  private async goHocVien(sessionId: number, studentId: number) {
    await this.sessions.withLock(async (tx) => {
      const cur = await tx.session.findUnique({ where: { id: sessionId }, include: { participants: true } }); if (!cur) return;
      const members = [...new Set<number>([...(cur.studentId ? [cur.studentId] : []), ...cur.participants.filter((p: any) => p.kind === 'participant').map((p: any) => p.studentId)])].filter((x) => x !== studentId);
      if (!members.length) await tx.session.delete({ where: { id: cur.id } });
      else { await tx.sessionParticipant.deleteMany({ where: { sessionId: cur.id, studentId } }); if (cur.studentId === studentId) await tx.session.update({ where: { id: cur.id }, data: { studentId: null } }); if (cur.category === DAT_CAT) await ganDiemDen(tx, { ids: [cur.id] }); }
    });
    kickSheetSync();
  }

  private async xuLy(act: 'huy' | 'doi', b: any) {
    const o = await this.timBuoi(act, b), { rules, code, st, loai, found } = o;
    const reason = String(b?.ly_do ?? '').trim().slice(0, 300);
    // Đổi: phải còn buổi trống cùng loại thì mới hủy buổi cũ (không để học viên mất buổi mà không có chỗ chọn lại)
    if (act === 'doi' && !(await this.coLichTrong(st.id, loai, rules.doiTrongNgay))) throw err(409, 'khong_co_lich_trong', `Hiện chưa còn buổi trống cùng loại trong ${rules.doiTrongNgay} ngày tới nên Trung tâm chưa hủy buổi cũ của Quý học viên. ${LIEN_HE}`);
    const { label } = await this.boBuoi(act, o, b, reason);
    // Đổi: mở link chọn lịch cho loại buổi này trong `doiTrongNgay` ngày kể cả khi quy tắc đăng ký đang khóa (học viên đã từng có buổi); hết hạn thì tự đóng lại
    const cat = LINK_CAT[loai];
    if (act === 'doi' && cat) await this.moLinkDoi(st.id, loai, rules.doiTrongNgay, snapOf(found));
    let link = '', hanLink = '', trangThai = '', ghiChu = '';
    if (cat) { try { const l = await this.sanTho.linkForN8n(st.id, cat, act === 'doi' ? rules.doiTrongNgay : undefined); link = l.url; hanLink = l.han; trangThai = l.state; ghiChu = l.state === 'open' ? '' : l.message; } catch { /* chưa cấu hình website */ } }
    return { ok: true, gui_xac_nhan: (await this.api.rules()).loaiBat.xac_nhan_lich === true, ma_buoi: code, con_lai: await this.conLai(st.id, rules), link_chon_lich: link, han_link: hanLink, trang_thai_link: trangThai, ghi_chu_link: ghiChu, message: act === 'huy' ? `Trung tâm đã hủy buổi ${label} của Quý học viên.` : `Trung tâm đã hủy buổi ${label}.${link && trangThai === 'open' ? ' Quý học viên chọn buổi mới bằng link bên dưới.' : ' Quý học viên vui lòng liên hệ Trung tâm để xếp buổi mới.'}` };
  }
}

@Controller('n8n')
@Public()
@UseGuards(N8nKeyGuard)
export class N8nTuHuyController {
  constructor(private s: N8nTuHuyService, private api: N8nApiService) {}
  @Get('hoc-vien') tra(@Query('zalo_id') zalo: string, @Query('sdt') sdt: string, @Query('hv_id') hv: string) { return this.s.tra({ zalo_id: zalo, sdt, hv_id: hv }); }
  @Post('doi-buoi') async doi(@Body() b: any, @Res({ passthrough: true }) res: any) {
    const r = await this.api.once(b?.request_id, 'doi-buoi', () => this.s.doi(b), 200);
    res.status(r.status);
    return r.body;
  }
  /** API A: buổi còn trống học viên được chọn. */
  @Get('lich-hoc/buoi-trong') buoiTrong(@Query() q: any) { return this.s.buoiTrong(q); }
  /** API B: đổi / đặt vào một khối giờ cụ thể (nguyên khối), chống gửi lặp theo request_id (lần trước không thành công thì xử lý lại). */
  @Post('lich-hoc/doi-buoi') async doiDat(@Body() b: any, @Res({ passthrough: true }) res: any) {
    const r = await this.api.once(b?.request_id, 'lich-hoc-doi-buoi', () => this.s.doiDat(b), 200, true);
    res.status(r.status);
    return r.body;
  }
  @Post('huy-buoi') async huy(@Body() b: any, @Res({ passthrough: true }) res: any) {
    const r = await this.api.once(b?.request_id, 'huy-buoi', () => this.s.huy(b), 200);
    res.status(r.status);
    return r.body;
  }
}
