import { Body, Controller, Get, Injectable, Post, Query, Res, UseGuards } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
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
import { N8nApiService, N8nKeyGuard, err } from './n8n-api.service';
import { N8nExtraService } from './n8n-extra.service';

const TEN_LOAI: Record<BuoiLoai, string> = { lt_online: 'Lý thuyết online', lt_truc_tiep: 'Lý thuyết trực tiếp', san_tho: 'Sân thô', dat: 'DAT', sa_hinh: 'Sa hình', cam_ung: 'Cảm ứng', thi: 'Thi' };
const PREFIX_LOAI: Record<string, BuoiLoai[]> = { lt: ['lt_online', 'lt_truc_tiep'], st: ['san_tho'], dat: ['dat'], sh: ['sa_hinh'], cu: ['cam_ung'], thi: ['thi'] };
const LINK_CAT: Partial<Record<BuoiLoai, string>> = { dat: 'duong_truong', san_tho: 'san_tho', sa_hinh: 'sa_hinh', cam_ung: 'sa_hinh' };
const LIEN_HE = 'Quý học viên vui lòng liên hệ Trung tâm.';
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
  private lyDoKhongHuy(r: { bat: boolean; chiHoSo: string; loaiDuocHuy: string[]; huyTruocGio: number }, o: { hv: string; verified: boolean; loai: BuoiLoai; start: number; attended: boolean; conHuy: number }): string {
    if (!this.inScope(r, o.hv)) return `Tính năng tự hủy lịch chưa áp dụng. ${LIEN_HE}`;
    if (!o.verified) return `Trung tâm cần xác minh tài khoản Zalo của Quý học viên trước khi hủy hoặc đổi lịch. ${LIEN_HE}`;
    if (!r.loaiDuocHuy.includes(o.loai)) return o.loai === 'thi' ? `Buổi thi không tự hủy được. ${LIEN_HE}` : `Loại buổi này không tự hủy được. ${LIEN_HE}`;
    if (o.attended || o.start <= Date.now()) return `Buổi này đã diễn ra. ${LIEN_HE}`;
    if (Date.now() > o.start - r.huyTruocGio * 3600e3) return `Đã quá hạn hủy (cần hủy trước giờ bắt đầu ít nhất ${r.huyTruocGio} giờ). ${LIEN_HE}`;
    if (o.conHuy <= 0) return `Quý học viên đã dùng hết lượt tự hủy trong khóa. ${LIEN_HE}`;
    return '';
  }

  /** Học viên theo Zalo ID đã gắn hoặc SĐT. `verified`: Zalo ID đã gắn ĐÚNG với hồ sơ (điều kiện để được tự hủy). */
  private async resolve(q: { zalo_id?: unknown; sdt?: unknown; hv_id?: unknown }) {
    const zalo = String(q.zalo_id ?? '').trim(), sdt = String(q.sdt ?? '').trim(), hv = String(q.hv_id ?? '').trim();
    if (!zalo && !sdt && !hv) throw err(400, 'du_lieu_sai', 'Cần zalo_id, sdt hoặc hv_id.');
    if (zalo && !/^\d{5,30}$/.test(zalo)) throw err(400, 'du_lieu_sai', 'zalo_id phải là dãy số.');
    const contact = zalo ? await this.prisma.zaloContact.findUnique({ where: { userId: zalo } }) : null;
    let st = null as Awaited<ReturnType<N8nApiService['student']>> | null;
    if (hv) st = await this.api.student(hv, '');
    else if (contact?.studentId) st = await this.prisma.student.findUnique({ where: { id: contact.studentId } });
    if (!st && sdt) st = await this.api.student(undefined, sdt);
    if (!st) throw err(404, 'khong_thay_hoc_vien', 'Không tìm thấy học viên.');
    if (!ACTIVE_FOR_TRAINING.includes(st.status)) throw err(404, 'khong_thay_hoc_vien', 'Không tìm thấy học viên đang học.');
    const env = await this.testEnv.get();
    if (!testAllowsHv(env, hvIdOf(st.id))) throw err(404, 'khong_thay_hoc_vien', 'Không tìm thấy học viên.');
    return { st, verified: !!contact && contact.studentId === st.id };
  }

  /** L1: học viên và các buổi trong 14 ngày tới. */
  async tra(q: { zalo_id?: unknown; sdt?: unknown }) {
    const { st, verified } = await this.resolve(q), rules = (await this.api.rules()).tuHuyDoi, hv = hvIdOf(st.id);
    const conLai = await this.conLai(st.id, rules), today = nowVN().date, to = addDays(today, 14);
    const sessions = await this.prisma.session.findMany({
      where: {
        date: { gte: dateToDb(today), lte: dateToDb(to) }, type: { in: ['Lý thuyết', 'Thực hành', 'Mô phỏng', 'Thi'] },
        AND: [{ OR: [{ studentId: st.id }, { participants: { some: { studentId: st.id, kind: 'participant' } } }, ...(st.classId ? [{ classId: st.classId, studentId: null, type: 'Lý thuyết', participants: { none: { kind: 'participant' } } }] : [])] }, { participants: { none: { studentId: st.id, kind: 'excluded' } } }],
      },
      include: { teacher: { select: { fullName: true } }, vehicle: { select: { plateNumber: true } }, class: { select: { location: true } }, attendance: { select: { id: true } } }, orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
    });
    const buoi: any[] = [];
    for (const s of sessions) {
      const online = String((s.data as any)?.mode ?? '') === 'online', loai = buoiLoai(s, online), ngay = dbToDate(s.date);
      if (!loai) continue;
      const start = vnTs(ngay, s.startTime);
      if (start <= Date.now()) continue;
      const ly = this.lyDoKhongHuy(rules, { hv, verified, loai, start, attended: s.attendance.length > 0, conHuy: conLai.huy });
      buoi.push({ ma_buoi: buoiCode(loai, hv, ngay, s.startTime), loai, ten_loai: TEN_LOAI[loai], ngay, bat_dau: s.startTime, ket_thuc: s.endTime, dia_diem: s.location || s.class?.location || '', giao_vien: s.teacher?.fullName ?? '', xe: s.vehicle?.plateNumber ?? '',
        duoc_huy: !ly, duoc_doi: false, han_huy: vnIso(start - rules.huyTruocGio * 3600e3), ly_do_khong: ly, ly_do_khong_doi: `Tính năng đổi lịch qua Zalo chưa mở. ${LIEN_HE}` });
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
  async huy(b: any) {
    const rules = (await this.api.rules()).tuHuyDoi;
    const code = String(b?.ma_buoi ?? '').trim(), m = BUOI_CODE_RE.exec(code);
    if (!m) throw err(400, 'du_lieu_sai', 'ma_buoi không hợp lệ.');
    if (!String(b?.hv_id ?? '').trim()) throw err(400, 'du_lieu_sai', 'Cần hv_id.');
    const { st, verified } = await this.resolve({ hv_id: b.hv_id, zalo_id: b.zalo_id }), hv = hvIdOf(st.id);
    if (!this.inScope(rules, hv)) throw err(409, 'tinh_nang_tat', `Tính năng tự hủy lịch chưa áp dụng. ${LIEN_HE}`);
    if (!verified) throw err(409, 'chua_xac_thuc', `Trung tâm cần xác minh tài khoản Zalo của Quý học viên trước khi hủy hoặc đổi lịch. ${LIEN_HE}`);
    if (m[2] !== hv) throw err(404, 'khong_thay_buoi', 'Không tìm thấy buổi học này của Quý học viên.');
    const loaiOk = PREFIX_LOAI[m[1]];
    if (!loaiOk.some((l) => rules.loaiDuocHuy.includes(l))) throw err(409, 'loai_khong_duoc_huy', m[1] === 'thi' ? `Buổi thi không tự hủy được. ${LIEN_HE}` : `Loại buổi này không tự hủy được. ${LIEN_HE}`);
    const ngay = `${m[3].slice(0, 4)}-${m[3].slice(4, 6)}-${m[3].slice(6)}`, gio = `${m[4].slice(0, 2)}:${m[4].slice(2)}`;
    const found = (await this.prisma.session.findMany({ where: { date: dateToDb(ngay), startTime: gio, OR: [{ studentId: st.id }, { participants: { some: { studentId: st.id, kind: 'participant' } } }] }, include: { attendance: { select: { id: true } }, participants: true, teacher: { select: { fullName: true } } } }))
      .find((s) => { const l = buoiLoai(s, String((s.data as any)?.mode ?? '') === 'online'); return !!l && loaiOk.includes(l); });
    if (!found) {
      if (await this.prisma.studentSelfAction.findUnique({ where: { studentId_maBuoi_action: { studentId: st.id, maBuoi: code, action: 'huy' } } })) throw err(409, 'da_huy', 'Buổi này đã được hủy trước đó.');
      throw err(404, 'khong_thay_buoi', 'Không tìm thấy buổi học này của Quý học viên.');
    }
    const loai = buoiLoai(found, String((found.data as any)?.mode ?? '') === 'online')!, conLai = await this.conLai(st.id, rules);
    const ly = this.lyDoKhongHuy(rules, { hv, verified, loai, start: vnTs(ngay, gio), attended: found.attendance.length > 0, conHuy: conLai.huy });
    if (ly) {
      const codeErr = !rules.loaiDuocHuy.includes(loai) ? 'loai_khong_duoc_huy' : found.attendance.length || vnTs(ngay, gio) <= Date.now() ? 'da_dien_ra' : conLai.huy <= 0 ? 'het_luot' : 'qua_han_huy';
      throw err(409, codeErr, ly);
    }
    const reason = String(b?.ly_do ?? '').trim().slice(0, 300);
    let rec;
    try { rec = await this.prisma.studentSelfAction.create({ data: { studentId: st.id, action: 'huy', maBuoi: code, loai, buoiDate: dateToDb(ngay), buoiStart: gio, reason, requestId: String(b?.request_id ?? '').slice(0, 100), source: String(b?.nguon ?? 'zalo').slice(0, 20) } }); }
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
        const history = [...(Array.isArray(cur.history) ? (cur.history as any[]) : []), { at: new Date().toISOString(), event: `Học viên ${st.fullName} tự hủy qua Zalo` }];
        await tx.session.update({ where: { id: cur.id }, data: { ...(cur.studentId === st.id ? { studentId: null } : {}), history: history as any } });
        return others.length;
      });
    } catch (e) { await this.prisma.studentSelfAction.delete({ where: { id: rec.id } }).catch(() => undefined); throw e; }
    // Đề nghị liên kết (buổi tự xếp qua link / đề nghị đổi giờ đang chờ) được rút để lịch nhất quán
    const when = new Date().toISOString();
    for (const r of await this.prisma.request.findMany({ where: { studentId: st.id, OR: [{ makeupSessionId: found.id, requestType: 'booking', status: 'approved' }, { requestType: 'reschedule', status: 'pending' }] } })) {
      const p: any = r.proposedData ?? {};
      if (r.requestType === 'reschedule' && p.source_session_id !== found.id) continue;
      await this.prisma.request.update({ where: { id: r.id }, data: { status: 'withdrawn', proposedData: { ...p, history: [...(Array.isArray(p.history) ? p.history : []), { at: when, event: 'Học viên tự hủy qua Zalo' }] } } });
    }
    const label = `${TEN_LOAI[loai]} ${found.startTime}–${found.endTime} ngày ${dmy(ngay)}`;
    await this.audit.log(SYS, 'delete', 'lich-hoc', found.id, `Học viên ${st.fullName} tự hủy qua Zalo: ${label}${reason ? ` (${reason})` : ''}`).catch(() => undefined);
    if (found.teacherId) await this.notify.send('giao_vien', found.teacherId, 'schedule', 'Học viên tự hủy buổi', `${st.fullName} đã tự hủy ${label}${con ? ` (buổi còn ${con} học viên)` : ''}.${reason ? ` Lý do: ${reason}.` : ''}`, `tu-huy-${rec.id}`).catch(() => false);
    kickSheetSync();
    let link = '', trangThai = '', ghiChu = '';
    const cat = LINK_CAT[loai];
    if (cat) { try { const l = await this.sanTho.linkForN8n(st.id, cat); link = l.url; trangThai = l.state; ghiChu = l.state === 'open' ? '' : l.message; } catch { /* chưa cấu hình website */ } }
    return { ok: true, ma_buoi: code, con_lai: await this.conLai(st.id, rules), link_chon_lich: link, trang_thai_link: trangThai, ghi_chu_link: ghiChu, message: `Trung tâm đã hủy buổi ${label} của Quý học viên.` };
  }
}

@Controller('n8n')
@Public()
@UseGuards(N8nKeyGuard)
export class N8nTuHuyController {
  constructor(private s: N8nTuHuyService, private api: N8nApiService) {}
  @Get('hoc-vien') tra(@Query('zalo_id') zalo: string, @Query('sdt') sdt: string) { return this.s.tra({ zalo_id: zalo, sdt }); }
  @Post('huy-buoi') async huy(@Body() b: any, @Res({ passthrough: true }) res: any) {
    const r = await this.api.once(b?.request_id, 'huy-buoi', () => this.s.huy(b), 200);
    res.status(r.status);
    return r.body;
  }
}
