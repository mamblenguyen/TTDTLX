import { noiOChoN8n, ruocCfg, viTriDonOut } from '../common/diem-den';
import { Controller, Get, Injectable, Query, UseGuards } from '@nestjs/common';
import { sanThoMoTu } from '../common/theory';
import { ModuleRef } from '@nestjs/core';
import { PrismaService } from '../prisma/prisma.service';
import { Public } from '../auth/decorators';
import { ProgressService } from '../common/progress.service';
import { SettingsService } from '../common/settings.service';
import { TestEnvService } from '../common/test-env.service';
import { testAllowsHv } from '../common/test-env';
import { hvIdOf } from '../common/n8n-api';
import { buoiCode, buoiLoai, treoGioTomTat } from '../common/n8n-jobs';
import { SCHOOLS_KEY, normalizeSchools } from '../common/schools';
import { truongCuaKhoa } from '../common/khoa-info';
import { remainText } from '../common/progress-alert';
const DON_VI: Record<string, string> = { buoi: 'buổi', gio: 'giờ', km: 'km', ngay: 'ngày' };
import { scheduleBalance } from '../common/fee-schedule';
import { paidAmount } from '../common/student-rules';
import { EXAM_PARTS } from '../common/class-rules';
import { SAN_THO_BLOCKS } from '../common/practice';
import { ngayVN } from '../common/zalo-quan-tam';
import { THU_LABEL } from '../common/week-booking';
import { addDays, dateToDb, dbToDate, isDate, nowVN } from '../common/time';
import { BookingService } from '../booking/booking.service';
import { TheoryService } from '../sessions/theory.service';
import { SessionsService } from '../sessions/sessions.service';
import { StudentFormService } from '../students/student-form.service';
import { N8nApiService, N8nKeyGuard, err } from './n8n-api.service';
import { N8nExtraService } from './n8n-extra.service';
import { daChuyenDat, duSanTho, sanThoToiDa, sanThoToiThieu } from '../common/san-tho-dat';
import { GhepRuocDatService } from './ghep-ruoc-dat.service';
import { pointOut } from './ghep-ruoc-dat.data';
import { lessonEndsOf, pickupRideInfos, pickupRuocOut } from '../sessions/pickup-info';
import { rideCode } from '../common/ghep-ruoc';
import { needsPickup, noPickup } from '../common/pickup';

const NOTIFY_KEY = 'dtlx_qldt_notify_settings';
const dmy = (d: string) => d.split('-').reverse().join('/');
const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
const vnTs = (date: string, hm: string) => Date.parse(`${date}T${hm}:00+07:00`);
const PART_LABEL = Object.fromEntries(EXAM_PARTS.map(([k, v]) => [k, v.replace(/ \(.*\)$/, '')])) as Record<string, string>;
/** Giai đoạn học (thứ tự của luồng đào tạo) → câu tiếng Việt. */
const GIAI_DOAN: Record<string, string> = {
  ho_so: 'Đang hoàn thiện hồ sơ', ly_thuyet: 'Đang học lý thuyết', san_tho: 'Đang học sân thô', sa_hinh: 'Đang học sa hình', dat: 'Đang học đường trường (DAT)',
  thuc_hanh: 'Đang học thực hành', cho_thi: 'Đã học xong, chờ thi', da_thi_dat: 'Đã thi đạt, chờ nhận bằng', da_co_bang: 'Đã có bằng', tam_dung: 'Đang tạm dừng (bảo lưu / nghỉ)',
};
const TEN_MUC: Record<string, string> = { san_tho: 'sân thô', sa_hinh: 'sa hình', duong_truong: 'DAT', cam_ung: 'cảm ứng sa hình' };

/**
 * API tóm tắt hồ sơ (n8n tự trả lời câu hỏi học viên) và thông tin chung của trung tâm. Chỉ ĐỌC, không ghi gì.
 * Gọi bằng zalo_id thì Zalo phải đã gắn đúng hồ sơ; gọi bằng hv_id chỉ dùng nội bộ (nhóm nhân viên).
 */
@Injectable()
export class N8nTomTatService {
  constructor(private prisma: PrismaService, private api: N8nApiService, private extra: N8nExtraService, private progress: ProgressService, private booking: BookingService,
    private theory: TheoryService, private sessions: SessionsService, private settings: SettingsService, private testEnv: TestEnvService, private mref: ModuleRef, private ghepRuoc: GhepRuocDatService) {}
  private form() { return this.mref.get(StudentFormService, { strict: false }); }

  private async resolve(q: any) {
    const zalo = String(q?.zalo_id ?? '').trim(), hv = String(q?.hv_id ?? '').trim();
    if (!zalo && !hv) throw err(400, 'du_lieu_sai', 'Cần zalo_id hoặc hv_id.');
    let st: Awaited<ReturnType<N8nApiService['student']>> | null = null, verified = false;
    if (zalo) {
      if (!/^\d{5,30}$/.test(zalo)) throw err(400, 'du_lieu_sai', 'zalo_id phải là dãy số.');
      const c = await this.prisma.zaloContact.findUnique({ where: { userId: zalo } });
      if (!c?.studentId) throw err(403, 'chua_xac_thuc_zalo', 'Zalo này chưa gắn với hồ sơ học viên nào nên không trả dữ liệu hồ sơ.');
      st = await this.prisma.student.findUnique({ where: { id: c.studentId } });
      if (st && hv && hvIdOf(st.id) !== hv.toLowerCase()) throw err(403, 'chua_xac_thuc_zalo', 'Zalo này gắn với hồ sơ khác hv_id đã gửi.');
      verified = !!st;
    } else st = await this.api.student(hv, '');
    if (!st) throw err(404, 'khong_thay_hoc_vien', 'Không tìm thấy học viên.');
    if (!testAllowsHv(await this.testEnv.get(), hvIdOf(st.id))) throw err(404, 'khong_thay_hoc_vien', 'Không tìm thấy học viên.');
    return { st, verified };
  }

  /** API 1: tóm tắt hồ sơ của một học viên. */
  async tomTat(q: any) {
    const { st, verified } = await this.resolve(q), d: any = st.data ?? {}, today = nowVN().date, hv = hvIdOf(st.id);
    const [owner, course, pays, pr, bk, tcfg, rules] = await Promise.all([
      st.ownerId ? this.prisma.staff.findUnique({ where: { id: st.ownerId }, select: { fullName: true, phone: true } }) : null,
      st.courseId ? this.prisma.course.findUnique({ where: { id: st.courseId }, select: { title: true } }) : null,
      this.prisma.payment.findMany({ where: { studentId: st.id }, select: { amount: true } }),
      this.progress.forStudent(st.id), this.booking.items(st.id), this.theory.config(), this.api.rules(),
    ]);
    const items = pr?.items ?? [], byLoai = (l: string) => items.find((x) => x.row.loai === l), bki = (bk.items ?? {}) as Record<string, any>;

    // Học phí
    const total = Number(st.tuitionTotal) || 0, paid = paidAmount(d.openingPaid, pays.reduce((a, p) => a + Number(p.amount), 0), pays.length, d.paidLegacy);
    const dot = scheduleBalance(Array.isArray(st.feeSchedule) ? (st.feeSchedule as any) : [], paid, today);
    const obs = await this.prisma.obligation.findMany({ where: { id: { in: (Array.isArray(d.extra_fees) ? d.extra_fees : []).map((f: any) => Number(f.id) || 0) } } });
    const phiKhac = (Array.isArray(d.extra_fees) ? d.extra_fees : []).flatMap((f: any) => { const o = obs.find((x) => x.id === Number(f.id)); if (!o || o.status === 'cancelled') return []; const amount = Number(o.amount), settled = Number(o.settledAmount); return [{ loai: String(f.type ?? ''), so_tien: amount, da_dong: settled, con_lai: Math.max(0, amount - settled), han: dbToDate(o.dueDate) || null }]; });
    const hoc_phi = { tong: total, da_dong: paid, con_lai: Math.max(0, total - paid), cac_dot: dot.map((r, i) => ({ dot: i + 1, so_tien: r.amount, han: r.date || null, da_dong: r.paid, con_lai: r.remaining, xong: r.remaining <= 0, qua_han: r.overdue })), phi_khac: phiKhac, ghi_chu: null as string | null };

    // Các buổi của cả khóa (đã học / vắng / chưa điểm danh / sắp học) + buổi thi
    const rows = await this.prisma.session.findMany({
      where: { type: { in: ['Lý thuyết', 'Thực hành', 'Mô phỏng', 'Thi'] }, AND: [{ OR: [{ studentId: st.id }, { participants: { some: { studentId: st.id, kind: { in: ['participant', 'guest'] } } } }, ...(st.classId ? [{ classId: st.classId, studentId: null, type: 'Lý thuyết', participants: { none: { kind: 'participant' } } }] : [])] }, { participants: { none: { studentId: st.id, kind: 'excluded' } } }] },
      include: { teacher: { select: { fullName: true } }, vehicle: { select: { plateNumber: true } }, class: { select: { location: true } }, attendance: { where: { studentId: st.id }, select: { attendanceStatus: true } } },
      orderBy: [{ date: 'asc' }, { startTime: 'asc' }], take: 400,
    });
    const cac_buoi: any[] = [], sanThoDd = await this.progress.sanThoCanDiemDanh();
    for (const s of rows) {
      const online = String((s.data as any)?.mode ?? '') === 'online', loai = buoiLoai(s, online), ngay = dbToDate(s.date);
      if (!loai) continue;
      const a = s.attendance[0]?.attendanceStatus, sap = vnTs(ngay, s.endTime || s.startTime) > Date.now();
      /* S1: buổi lý thuyết đã qua giờ tính là đã học theo ngày (không cần điểm danh); sân thô cũng vậy khi tắt "Sân thô cần điểm danh" */
      const theoNgay = loai === 'lt_online' || loai === 'lt_truc_tiep' || (loai === 'san_tho' && !sanThoDd);
      const trang_thai = a === 'co_mat' ? 'da_hoc' : a === 'vang' ? 'vang' : a ? String(a) : sap ? 'sap_hoc' : theoNgay ? 'da_hoc' : 'chua_diem_danh';
      cac_buoi.push({ ma_buoi: buoiCode(loai, hv, ngay, s.startTime), loai, ngay, bat_dau: s.startTime, ket_thuc: s.endTime, giao_vien: s.teacher?.fullName ?? '', dia_diem: online ? 'Online' : s.location || s.class?.location || '', xe: s.vehicle?.plateNumber ?? '', trang_thai, ruoc: null, _cat: s.category ?? '', _sid: s.id });
    }
    const exams = (await this.prisma.examSession.findMany({ orderBy: { examDate: 'asc' } })).filter((e) => ((e.data as any)?.hoc_vien_ids ?? []).includes(st.id));
    for (const e of exams) {
      const ed: any = e.data ?? {}, ngay = dbToDate(e.examDate), gio = /^\d{2}:\d{2}$/.test(String(ed.gio ?? '')) ? String(ed.gio) : '';
      if (!ngay) continue;
      cac_buoi.push({ ma_buoi: buoiCode('thi', hv, ngay, gio || '00:00'), loai: 'thi', ngay, bat_dau: gio, ket_thuc: '', giao_vien: '', dia_diem: e.location ?? '', xe: '', trang_thai: ngay >= today ? 'sap_thi' : 'da_thi', ruoc: null, _cat: '', _eid: e.id });
    }
    cac_buoi.sort((x, y) => `${x.ngay} ${x.bat_dau}`.localeCompare(`${y.ngay} ${y.bat_dau}`));
    // Rước của từng buổi: ghép rước DAT (học viên Cần Thơ) và rước đi học sân thô / cảm ứng / thi (học viên văn phòng tỉnh)
    const tinh = await pickupRideInfos(this.prisma, { studentId: st.id });
    const gcfg = await this.ghepRuoc.config(), drs = await this.prisma.datRide.findMany({ where: { studentId: st.id, status: 'da_xep', sessionId: { not: null } }, include: { point: true, session: { include: { teacher: { select: { phone: true } } } } } });
    const reqs = await this.prisma.pickupRequest.findMany({ where: { studentId: st.id }, select: { id: true, kind: true, sourceId: true, chieu: true, datSessionId: true, meta: true } });
    const le = await lessonEndsOf(this.prisma, rows.filter((s) => s.category === 'duong_truong').map((s) => ({ id: s.id, startTime: s.startTime, endTime: s.endTime })));   // buổi DAT có rước: giờ học thật
    /** Trạng thái rước 2 chặng của buổi sân thô / cảm ứng / thi (học viên tỉnh): da_ghep | cho_ghep | tu_di / tu_ve | ve_hom_sau | khong_ap_dung. */
    const trangThai = (kind: string, src: number) => {
      const mine = reqs.filter((r) => r.kind === kind && r.sourceId === src); if (!mine.length) return null;
      const di = mine.find((r) => (r.chieu ?? 'di') === 'di'), ve = mine.find((r) => r.chieu === 've'), md = (r: any) => (r?.meta && typeof r.meta === 'object' ? r.meta : {}) as any;
      return { di: !di ? 'khong_ap_dung' : md(di).tuLo ? 'tu_di' : di.datSessionId ? 'da_ghep' : 'cho_ghep', ve: kind === 'thi' || !ve ? 'khong_ap_dung' : md(ve).tuLo ? 'tu_ve' : ve.datSessionId ? 'da_ghep' : md(ve).veHomSau ? 've_hom_sau' : 'cho_ghep', da_nhan: !!md(di).daNhan };
    };
    for (const b of cac_buoi) {
      if (b._eid) { const x = tinh.find((y) => y.kind === 'thi' && y.sourceId === b._eid && y.chieu === 'di'); if (x) b.ruoc = pickupRuocOut(x); const tt = trangThai('thi', b._eid); if (tt) b.ruoc_trang_thai = tt; continue; }
      if (b.loai === 'dat') { const l = le.get(b._sid); if (l) Object.assign(b, { ket_thuc: l.ket_thuc, ket_thuc_thay: l.ket_thuc_thay, phut_ruoc: l.phut_ruoc }); const r = drs.find((y) => y.sessionId === b._sid); if (r) b.ruoc = { kieu: 'ghep_ruoc_dat', ma_ghep: rideCode(r.id), gio_don: r.gioDon, diem_don: r.point ? pointOut(r.point, gcfg.diemDenMacDinh) : null, sdt_giao_vien: r.session?.teacher?.phone ?? '' }; continue; }
      const x = tinh.find((y) => y.kind !== 'thi' && y.sourceId === b._sid && y.chieu === 'di'); if (x) b.ruoc = pickupRuocOut(x);
      const xv = tinh.find((y) => y.kind !== 'thi' && y.sourceId === b._sid && y.chieu === 've');
      if (b.loai === 'san_tho' || b.loai === 'cam_ung') { const tt = trangThai(b.loai === 'cam_ung' ? 'cam_ung' : 'san_tho', b._sid); if (tt) { b.ruoc_ve = xv ? pickupRuocOut(xv) : null; b.ruoc_trang_thai = tt; } }
    }
    const daXep = (cat: string) => cac_buoi.filter((b) => b._cat === cat && b.trang_thai === 'sap_hoc').length;

    // Tiến độ từng phần
    const lt = byLoai('ly_thuyet'), onl = byLoai('ly_thuyet_online'), sto = byLoai('san_tho'), sh = byLoai('sa_hinh'), cu = byLoai('cam_ung'), dt = byLoai('duong_truong');
    const th = d.theory ?? {}, ngayMoSom = tcfg.earlyAfterDays > 0 && isDate(th.startDate) ? addDays(th.startDate, tcfg.earlyAfterDays) : null;
    const lyDo = (it: any) => String(it?.ly_do ?? String(it?.note ?? '').split(' — Tiến độ:')[0]);
    const muc = (cat: string) => { const it = bki[cat]; return { mo: it?.status === 'open', ly_do_chua_mo: it && it.status !== 'open' && it.status !== 'done' && it.status !== 'full' ? lyDo(it) || null : null, ...(it?.ngay_mo ? { ngay_mo: it.ngay_mo } : {}) }; };
    /* Lý thuyết: số buổi đã học = max(buổi điểm danh có mặt, buổi đã qua giờ theo lịch và không bị ghi vắng); xong chuỗi thì đủ */
    const ltCan = lt ? Number(lt.row.so_luong) : 0, ltQua = cac_buoi.filter((b) => (b.loai === 'lt_online' || b.loai === 'lt_truc_tiep') && b.trang_thai === 'da_hoc').length;
    const ltDaHoc = lt ? (lt.ok ? Math.max(ltCan, r2(lt.value)) : Math.min(ltCan, Math.max(r2(lt.value), ltQua))) : 0;
    const ltMode = th.mode ?? d.theoryChoice?.mode ?? null, ltTen = ltMode === 'online' ? 'Lý thuyết học online theo lịch' : lt?.row.ten ?? 'Lý thuyết';
    const treoAt = [...(Array.isArray(d.events) ? d.events : [])].reverse().find((e: any) => e?.changes?.['Giờ học online']);
    const tk = String(d.tkTreoGio?.trang_thai ?? '');
    const sanThoDangKy = d.sanTho?.want !== 'no';
    const dat = this.api.datStats(items);
    /* Sân thô: đủ số buổi bắt buộc (4) là xong, học thêm tới 6 là tùy học viên; có buổi DAT đầu tiên thì không chọn thêm sân thô */
    const chuyenDat = sto ? await daChuyenDat(this.prisma, st.id, d) : false, sanThoCan = sto ? sanThoToiThieu(sto.row as any) : 0, sanThoMax = sto ? sanThoToiDa(sto.row as any) : 0, sanThoXong = !!sto && duSanTho(sto as any);
    const tien_do = {
      ly_thuyet: lt ? { hinh_thuc: ltMode, ten: ltTen, da_hoc: ltDaHoc, da_diem_danh: r2(lt.value), can: ltCan, xong: !!lt.ok, ngay_bat_dau: isDate(th.startDate) ? th.startDate : null, ngay_ket_thuc: isDate(th.endDate) ? th.endDate : null } : null,
      treo_gio: onl ? { ngay_bat_dau: isDate(d.treoGioBatDau) ? d.treoGioBatDau : null, can_gio: Number(onl.row.so_luong), gio_da_ghi_nhan: r2(onl.value), da_xac_nhan_du: !!onl.ok, ngay_xac_nhan: onl.ok && treoAt?.at ? new Date(treoAt.at).toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }) : null, da_co_tai_khoan: tk === 'da_co' || tk === 'da_cap' ? true : tk === 'chua_co' ? false : null } : null,
      san_tho: sto ? { dang_ky: sanThoDangKy, mien: !sanThoDangKy, da_hoc: r2(sto.value), da_xep: daXep('san_tho'), can: sanThoCan, toi_thieu: sanThoCan, toi_da: sanThoMax, xong: sanThoXong, da_chuyen_dat: chuyenDat, mo_tu: sanThoMoTu(tcfg, th.startDate || th.endDate ? th : null), ...(sanThoDangKy ? muc('san_tho') : { mo: false, ly_do_chua_mo: 'Trung tâm đã miễn sân thô cho học viên' }) } : null,
      sa_hinh: sh ? { bat_buoc: !!sh.row.bat_buoc, da_hoc: r2(sh.value), da_xep: daXep('sa_hinh'), can: Number(sh.row.so_luong), don_vi: DON_VI[sh.row.don_vi] ?? sh.row.don_vi, xong: !!sh.ok, ...muc('sa_hinh'), cho_xong_san_tho: false, ...(sh.ok ? {} : { ghi_chu_moi: 'Lịch sa hình do nhân viên trung tâm sắp xếp, hệ thống không tự gửi tin mời.' }) } : null,
      cam_ung: cu ? { da_hoc: r2(cu.value), can: Number(cu.row.so_luong), don_vi: DON_VI[cu.row.don_vi] ?? cu.row.don_vi, ...(cu.row.gio_kem ? { gio_can: Number(cu.row.gio_kem), gio_da: r2(cu.hours) } : {}), xong: !!cu.ok, mo: bki.sa_hinh ? bki.sa_hinh.status !== 'locked' : false } : null,
      dat: dt ? { km_da: dat.km, km_can: dat.km_can, gio_da: dat.gio, gio_can: dat.gio_can, gio_dem_da: dat.gio_dem, gio_dem_can: dat.gio_dem_can, gio_so_tu_dong_da: dat.gio_so_tu_dong_da_hoc, gio_so_tu_dong_can: dat.gio_so_tu_dong_can, da_xep: daXep('duong_truong'), xong: !!dt.ok, ...muc('duong_truong') } : null,
    };
    const con_thieu = items.filter((p) => p.row.bat_buoc && !p.ok && p.row.loai !== 'thi').map((p) => p.row.loai === 'ly_thuyet' ? remainText({ ...p, row: { ...p.row, ten: ltTen }, value: ltDaHoc } as any) : remainText(p as any));

    // Giai đoạn + bước tiếp theo
    let giai_doan = 'thuc_hanh';
    if (st.status === 'Đã cấp GPLX') giai_doan = 'da_co_bang';
    else if (st.status === 'Đã thi đạt') giai_doan = 'da_thi_dat';
    else if (['Bảo lưu', 'Nghỉ', 'Lưu trữ'].includes(st.status)) giai_doan = 'tam_dung';
    else if (!['Đang học', 'Chờ thi'].includes(st.status)) giai_doan = 'ho_so';
    else if (lt && !lt.ok) giai_doan = 'ly_thuyet';
    else if (sto && sanThoDangKy && !sanThoXong && !chuyenDat) giai_doan = 'san_tho';
    else if (sh && !sh.ok && sh.row.bat_buoc) giai_doan = 'sa_hinh';
    else if (dt && !dt.ok) giai_doan = 'dat';
    else if (!con_thieu.length || st.status === 'Chờ thi') giai_doan = 'cho_thi';
    const sapThi = exams.map((e) => ({ e, ngay: dbToDate(e.examDate) })).find((x) => x.ngay >= today);
    /* `chu` là câu cho HỌC VIÊN đọc: ngắn, không số ngày tính toán; `ghi_chu` là phần giải thích cho nhân viên */
    type Buoc = { chu: string; ghi_chu: string | null; ro?: boolean };
    const buoc = (chu: string, ghi_chu: string | null = null, ro = true): Buoc => ({ chu, ghi_chu, ro });
    const next = (cat: string): Buoc | null => { const it = bki[cat]; if (!it || it.status === 'done' || it.status === 'full') return null; const ten = TEN_MUC[cat];
      if (it.status === 'open') return buoc(`Đăng ký lịch học ${ten}`, 'Đã mở đăng ký');
      return it.ngay_mo ? buoc(`Học ${ten} từ ${dmy(it.ngay_mo)}`, `Mở đăng ký sau buổi lý thuyết đầu ${tcfg.earlyAfterDays} ngày`) : buoc(`Chờ mở lịch học ${ten}`, lyDo(it) || null, false); };
    /* Đủ 4 buổi, còn học thêm sân thô được: nêu cả hai lựa chọn */
    const themSanTho = giai_doan === 'dat' && sanThoXong && bki.san_tho?.status === 'open', datTiep = giai_doan === 'dat' ? next('duong_truong') : null;
    const datBuoc = datTiep && themSanTho ? { ...datTiep, chu: bki.duong_truong?.status === 'open' ? 'Đăng ký học DAT hoặc học thêm sân thô' : `${datTiep.chu}, trong lúc chờ có thể học thêm sân thô` } : datTiep;
    const sanThoTiep = giai_doan === 'ly_thuyet' && sanThoDangKy ? next('san_tho') : null;
    const tiep: Buoc | null = giai_doan === 'da_co_bang' ? null : giai_doan === 'da_thi_dat' ? buoc('Chờ nhận bằng') : giai_doan === 'ho_so' ? buoc('Hoàn thiện hồ sơ với trung tâm') : giai_doan === 'tam_dung' ? buoc('Liên hệ trung tâm để học tiếp') : giai_doan === 'cho_thi' ? buoc(sapThi ? `Thi ngày ${dmy(sapThi.ngay)}` : 'Chờ trung tâm xếp lịch thi')
      : giai_doan === 'ly_thuyet' ? (sanThoTiep?.ro ? sanThoTiep : ltDaHoc > 0 ? buoc(`Học tiếp lý thuyết, đã học ${ltDaHoc}/${ltCan} buổi`) : buoc('Học lý thuyết', `Cần học ${ltCan} buổi`))
      : datBuoc ?? next({ san_tho: 'san_tho', sa_hinh: 'sa_hinh', dat: 'duong_truong' }[giai_doan] ?? '') ?? (con_thieu[0] ? buoc(con_thieu[0]) : null);
    const buoc_tiep_theo = tiep?.chu ?? null, buoc_tiep_theo_ghi_chu = tiep?.ghi_chu ?? null;

    // Thi
    const ready = await this.form().examReadiness(st).catch(() => null);
    const last = await this.prisma.examResult.findFirst({ where: { studentId: st.id }, orderBy: [{ attemptNo: 'desc' }, { id: 'desc' }] });
    const lm: any = last?.data ?? {};
    const thi = {
      du_dieu_kien: ready ? !!ready.ready : null, thieu: ready ? ready.checks.filter((c: any) => !c.ok).map((c: any) => (c.note ? `${c.label} (${c.note})` : c.label)) : [],
      lich_thi: sapThi ? { ngay: sapThi.ngay, gio: /^\d{2}:\d{2}$/.test(String((sapThi.e.data as any)?.gio ?? '')) ? String((sapThi.e.data as any).gio) : null, dia_diem: sapThi.e.location || null, noi_dung: ((sapThi.e.data as any)?.exam_parts?.length ? (sapThi.e.data as any).exam_parts : EXAM_PARTS.map(([k]) => k)).map((k: string) => PART_LABEL[k] ?? k).join(', ') } : null,
      ket_qua: last ? { ngay: lm.exam_date ?? null, lan: last.attemptNo, ...Object.fromEntries((Array.isArray(lm.exam_parts) ? lm.exam_parts : []).map((k: string) => [k, lm[k] === 'dat'])), dat: last.overallResult === 'dat' } : null,
    };
    const nhan_bang = d.bang?.ve === true ? { ngay: String(d.bang.at ?? '').slice(0, 10) || null, dia_diem: String(d.bang.diaDiem ?? '') || null, nhan_tu: String(d.bang.nhanTu ?? '') || null } : null;

    const c = await this.prisma.studentSelfAction.groupBy({ by: ['action'], where: { studentId: st.id }, _count: { _all: true } }), n = (a: string) => c.find((x) => x.action === a)?._count._all ?? 0;
    const r = rules.tuHuyDoi;
    return {
      ok: true, hv_id: hv, da_xac_thuc_zalo: verified, ho_ten: st.fullName, hang: st.licenseClass ?? '', khoa_hoc: course?.title ?? null, trang_thai_ho_so: st.status,
      ngay_nhap_hoc: dbToDate(st.intakeDate) || null, ngay_tao_ho_so: ngayVN(st.createdAt), gui_tu_ngay: rules.chiGuiTuNgay || null, phu_trach: owner ? { ten: owner.fullName, sdt: owner.phone ?? null } : null,
      hoc_phi, giai_doan, giai_doan_ten: GIAI_DOAN[giai_doan], buoc_tiep_theo, buoc_tiep_theo_ghi_chu, tien_do, con_thieu, thi, nhan_bang,
      giay_to_thieu: await this.extra.boSung(st.id).catch(() => []), kham_suc_khoe_het_han: isDate(String(d.gks_han ?? '')) ? String(d.gks_han) : null,
      tu_huy_doi: { con_huy: Math.max(0, r.soLanHuy - n('huy')), con_doi: Math.max(0, r.soLanDoi - n('doi')), truoc_gio: r.huyTruocGio },
      ghep_ruoc: await this.ghepRuoc.summary(st.id).catch(() => []),
      noi_dang_ky: needsPickup(st.province) ? String(st.province).trim() : 'Cần Thơ', co_ruoc: !noPickup(st.data), ...noiOChoN8n(st, await ruocCfg(this.prisma)), vi_tri_don: viTriDonOut(st),
      treo_gio: treoGioTomTat({ tk: await this.api.tkConfig(), schools: normalizeSchools(await this.settings.get(SCHOOLS_KEY, null)), khoaTruongId: await truongCuaKhoa(this.prisma, st.classId), data: d, lms: tcfg.lms, coCccd: !!st.cccd, online: onl ? { can: Number(onl.row.so_luong), da: r2(onl.value) } : null }),
      cac_buoi: cac_buoi.map(({ _cat, _sid, _eid, ...b }) => b),
    };
  }

  /** API 2: thông tin chung của trung tâm, đọc từ CMS (không viết cứng). */
  async thongTin() {
    const ns: any = (await this.settings.get<Record<string, any>>(NOTIFY_KEY, {})) ?? {}, t = await this.theory.config(), p = await this.sessions.practiceConfig(), rules = await this.api.rules();
    const s = (k: string) => String(ns[k] ?? '').trim() || null;
    const mode = (m: { weekday: number; start: string; end: string; place: string }, online: boolean) => ({ thu: THU_LABEL[m.weekday] ?? null, bat_dau: m.start, ket_thuc: m.end || addHours(m.start, 3), [online ? 'noi_hoc' : 'dia_diem']: m.place || (online ? null : s('contact_address')) });
    const tuan = (w: any) => ({ bat: !!w?.bat, toi_da: w?.soBuoi ?? null, ngay_moi: (w?.ngayMoi ?? []).map((x: number) => THU_LABEL[x]).join(', ') || null, hien_thi: w?.hienThi ?? null });
    return {
      ok: true, ten: s('contact_center_name'), dia_chi: s('contact_address'), hotline: s('contact_phone'), zalo: s('contact_zalo'), gio_lam_viec: s('contact_hours'),
      ly_thuyet: { online: mode(t.online, true), truc_tiep: mode(t.offline, false), so_buoi: t.sessions, mo_san_tho_sau_ngay: t.earlyAfterDays },
      khung_gio_thuc_hanh: SAN_THO_BLOCKS.map((b) => ({ khung: b.key, bat_dau: b.start, ket_thuc: b.end })),
      chon_lich_theo_tuan: { san_tho: tuan(p.tuanSanTho), dat: tuan(p.tuanDat), sa_hinh: tuan(p.tuanSaHinh) },
      tu_huy_doi: { truoc_gio: rules.tuHuyDoi.huyTruocGio, so_lan_huy: rules.tuHuyDoi.soLanHuy, so_lan_doi: rules.tuHuyDoi.soLanDoi },
      dia_diem_sa_hinh: s('contact_sa_hinh_place'), dia_diem_thi: s('contact_exam_place'),
      ghep_ruoc: await this.ghepRuoc.infoForN8n(),
    };
  }
}
function addHours(hm: string, h: number) { const [a, b] = hm.split(':').map(Number); const m = a * 60 + b + h * 60; return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; }

@Controller('n8n')
@Public()
@UseGuards(N8nKeyGuard)
export class N8nTomTatController {
  constructor(private s: N8nTomTatService) {}
  /** API 1: tóm tắt hồ sơ để n8n trả lời câu hỏi của học viên. */
  @Get('hoc-vien/tom-tat') tomTat(@Query() q: any) { return this.s.tomTat(q); }
  /** API 2: thông tin chung của trung tâm (CMS). */
  @Get('thong-tin-trung-tam') thongTin() { return this.s.thongTin(); }
}
