import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { xeLabel } from '../common/xe-label';
import { datChoThay, ganDiemDen, ruocCfg, NOI_O_SELECT } from '../common/diem-den';
import { diemDenCua } from '../common/noi-o';
import { tinhOf } from '../common/ghep-ruoc';
import { PrismaService } from '../prisma/prisma.service';
import { SessionsService } from '../sessions/sessions.service';
import { ProgressService } from '../common/progress.service';
import { NotifyService } from '../common/notify.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, isAdmin, isScheduler, isStudent } from '../auth/access';
import { ACTIVE_FOR_TRAINING, INACTIVE_STATUSES, SESSION_CATEGORIES } from '../common/constants';
import { CAU_CHUA_DOI_CHIEU, freshGoc, gocCarTaken, gocCarsOf, gocReadable, gocRows } from '../common/sheet-goc';
import { RowSession, availabilityErrors, offHit, offRangesOf, sessionConflicts, teacherIssues, vehicleErrors, vehicleTraits } from '../common/rules';
import { addDays, dateToDb, dbToDate, isDate, nightFraction, nowVN, toClock, toMinutes } from '../common/time';
import { TheoryService } from '../sessions/theory.service';
import { TestEnvService } from '../common/test-env.service';
import { testOpensDat } from '../common/test-env';
import { categoryAllowed, earlyByDays, practiceAccess, sanThoMoTu } from '../common/theory';
import { EVENING_FROM, eveningOffSlot, gearOk, isAutomatic } from '../common/auto-limits';
import { DAT } from '../common/practice';
import { CAU_DA_CHUYEN_DAT, daChuyenDat, duSanTho } from '../common/san-tho-dat';
import { Proposal, advance, canReviewStage, canonicalStage, isSlotProposal, kindOf, newProposal, nextReviewer, normalize, stageLabel, stagesOf } from '../common/proposal';

import { TEACHER_STAFF } from '../common/teacher-staff';
import { kickSheetSync } from '../common/sheet-kick';
import { SessSnap, emitLich, snapOf } from '../common/lich-bus';
export const SETTINGS = { leadMinutes: 120, horizonDays: 30, linkHorizonDays: 10, maxPending: 3, dayStart: '06:00', dayEnd: '20:00', step: 30, durations: Array.from({ length: 23 }, (_, i) => 60 + i * 30), defaultDuration: 60 };
const PRACTICE = ['san_tho', 'sa_hinh', 'duong_truong', 'thi_thu'];
const SAN_THO = 'san_tho';
const joinsBooking = (c: unknown) => c === SAN_THO || c === DAT;   // hạng mục học viên đặt giờ được ghép chung buổi
const membersOf = (s: any): number[] => [...new Set<number>([...(s.studentId ? [s.studentId] : []), ...(s.participants ?? []).filter((q: any) => q.kind === 'participant').map((q: any) => q.studentId)])];
const ts = (date: string, time: string) => new Date(`${date}T${time}:00+07:00`).getTime();

export interface Slot { teacher: number; vehicle: number; date: string; start: string; end: string }
export const parseSlot = (s: unknown): Slot => {
  const p = String(s ?? '').split('|');
  if (p.length !== 5 || !/^\d+$/.test(p[0]) || !/^\d+$/.test(p[1])) throw new BadRequestException('Khung giờ đã chọn không hợp lệ.');
  return { teacher: +p[0], vehicle: +p[1], date: p[2], start: p[3], end: p[4] };
};

/** Xe của buổi nhóm đang bận việc khác theo lịch làm việc chung. */
const xeBanSheet = (s: Slot): string[] => sessionConflicts({ classId: null, teacherId: null, vehicleId: s.vehicle, date: s.date, start: s.start, end: s.end, studentIds: [] }, gocRows(s.date), new Map());

@Injectable()
export class BookingService {
  constructor(private prisma: PrismaService, private sessions: SessionsService, private progress: ProgressService, private notify: NotifyService, private audit: AuditService, private theory: TheoryService, private testEnv: TestEnvService) {}

  /* ---------- tiến độ: hạng mục nào còn đặt được ---------- */
  async planned(studentId: number, excludeSessionId = 0) {
    const out: Record<string, { sessions: number; hours: number }> = {};
    const add = (cat: string, minutes: number) => { const o = (out[cat] ??= { sessions: 0, hours: 0 }); o.sessions++; o.hours += minutes / 60; };
    const today = dateToDb(nowVN().date);
    for (const s of await this.prisma.session.findMany({ where: { ...(excludeSessionId ? { id: { not: excludeSessionId } } : {}), OR: [{ studentId }, { participants: { some: { studentId, kind: 'participant' } } }], date: { gte: today }, type: 'Thực hành', attendance: { none: {} } }, include: { participants: true } })) add(s.category ?? 'thuc_hanh', (toMinutes(s.endTime) - toMinutes(s.startTime)) / (s.category === DAT ? Math.max(1, membersOf(s).length) : 1));   // DAT ghép: chia giờ cho số người trong buổi
    for (const r of await this.prisma.request.findMany({ where: { studentId, requestType: 'booking', status: 'pending' } })) { const p = r.proposedData as any; if (kindOf(p) === 'book') add(p.hang_muc, (toMinutes(p.to.gio_ket_thuc) - toMinutes(p.to.gio_bat_dau)) / (p.hang_muc === DAT ? await this.datShare(studentId, p.to) : 1)); }
    return out;
  }

  /** Số người sẽ chia một đề nghị DAT đang chờ: bản thân + người đã có trong buổi / đang chờ cùng khung (không quá số tối đa). */
  private async datShare(studentId: number, to: any): Promise<number> {
    const slot: Slot = { teacher: to.giao_vien_id, vehicle: to.xe_id, date: to.ngay, start: to.gio_bat_dau, end: to.gio_ket_thuc };
    const g = await this.groupSlot(this.prisma, slot, DAT, studentId);
    const others = new Set<number>([...(g.group?.members ?? []), ...g.holdStudents]); others.delete(studentId);
    return Math.min(others.size + 1, g.max);
  }

  /** Tiến độ học của học viên (trang "Chọn tiếp"). */
  tienDo(studentId: number) { return this.progress.forStudent(studentId); }

  /** opts.excludeSessionId: không tính buổi này (đổi buổi qua Zalo: buổi cũ sẽ bỏ sau khi đặt được buổi mới); opts.allowCat: loại buổi đang đổi, không bị quy tắc điều kiện khóa (như đổi qua link). */
  async items(studentId: number, opts: { excludeSessionId?: number; allowCat?: string } = {}) {
    const st = await this.prisma.student.findUnique({ where: { id: studentId } });
    if (!st) throw new NotFoundException('Không tìm thấy học viên.');
    if (!ACTIVE_FOR_TRAINING.includes(st.status)) return { error: 'Hồ sơ của bạn chưa ở trạng thái đang học nên chưa tự đặt giờ được. Hãy liên hệ trung tâm.', items: {} as Record<string, any> };
    const pr = await this.progress.forStudent(studentId);
    if (!pr?.rows.length) return { error: 'Khóa học của bạn chưa có chương trình học trên hệ thống nên chưa đặt giờ được. Vui lòng liên hệ trung tâm.', items: {} };
    const planned = await this.planned(studentId, opts.excludeSessionId ?? 0);
    const items: Record<string, any> = {};
    const wantSanTho = (st.data as any)?.sanTho?.want, chuyenDat = await daChuyenDat(this.prisma, studentId, st.data);
    for (const cat of PRACTICE) {
      if (cat === SAN_THO && wantSanTho === 'no') continue;   // trung tâm đã miễn sân thô (coi như đủ)
      let has = false, open: any = null, full = false; const notes: string[] = [];
      for (const p of pr.items.filter((x) => x.row.loai === cat)) {
        has = true; const plan = planned[cat] ?? { sessions: 0, hours: 0 }; const r = p.row;
        const lim = cat === SAN_THO ? Math.max(r.so_luong, r.toi_da || 0) : r.so_luong, ok = cat === SAN_THO ? p.value + 1e-4 >= lim : p.ok;
        const text = `${p.value}/${r.so_luong}${cat === SAN_THO && lim > r.so_luong ? '–' + lim : ''} ${{ buoi: 'buổi', gio: 'giờ', km: 'km', ngay: 'ngày' }[r.don_vi]}${r.gio_kem ? ` · ${p.hours}/${r.gio_kem} giờ` : ''}`;
        if (ok) { notes.push(`${r.ten}: ${text} (đã đủ)`); continue; }
        const isFull = r.don_vi === 'gio' ? p.value + plan.hours + 1e-4 >= r.so_luong : r.don_vi === 'km' ? !!r.gio_kem && p.hours + plan.hours + 1e-4 >= r.gio_kem : p.value + plan.sessions + 1e-4 >= lim;
        if (isFull) { notes.push(`${r.ten}: ${text} (đã xếp đủ)`); full = true; continue; }
        // Ghi rõ cho học viên: đã học bao nhiêu, đã xếp (chờ học/chờ duyệt) bao nhiêu, còn đăng ký thêm được bao nhiêu
        const unit = ({ buoi: 'buổi', gio: 'giờ', km: 'km', ngay: 'ngày' } as Record<string, string>)[r.don_vi] ?? '', f1 = (n: number) => String(Math.round(n * 10) / 10).replace('.', ',');
        const byHours = r.don_vi === 'gio' || (r.don_vi === 'km' && !!r.gio_kem);   // tính theo giờ: số giờ DAT/ban đêm...
        const done = byHours ? (r.don_vi === 'km' ? p.hours : p.value) : p.value, need: number = byHours ? (r.don_vi === 'km' ? r.gio_kem ?? 0 : r.so_luong) : lim, queued = byHours ? plan.hours : plan.sessions;
        const left = Math.max(0, need - done - queued), u = byHours ? 'giờ' : unit;
        open = { name: r.ten, stats: { need: f1(need), done: f1(done), queued: f1(queued), left: f1(left), unit: u, min: cat === SAN_THO && lim > r.so_luong ? f1(r.so_luong) : '' }, note: `${cat === SAN_THO && lim > r.so_luong ? `Bắt buộc ${f1(r.so_luong)} ${u}, học được tối đa ${f1(need)} ${u}` : `Cần ${f1(need)} ${u}`} · đã học ${f1(done)} · đã xếp ${f1(queued)} (chờ học/chờ duyệt) · còn đăng ký thêm được ${f1(left)} ${u}` }; break;
      }
      if (!has) continue;
      const label = SESSION_CATEGORIES[cat][0];
      items[cat] = open ? { label, name: open.name, status: 'open', note: open.note, stats: open.stats } : { label, name: label, status: full ? 'full' : 'done', note: notes.join(' ') };
    }
    if (items.thi_thu?.status === 'open') for (const before of ['sa_hinh', 'duong_truong']) if (pr.items.some((x) => x.row.loai === before && x.row.bat_buoc) && items[before] && items[before].status !== 'done') { items.thi_thu = { ...items.thi_thu, status: 'locked', ly_do: `Cần học xong ${items[before].label.toLowerCase()} trước khi đặt giờ thi thử.`, tien_do: items.thi_thu.note, note: `Cần học xong ${items[before].label.toLowerCase()} trước khi đặt giờ thi thử. — Tiến độ: ${items.thi_thu.note}` }; break; }
    // Đang học lý thuyết: chỉ đặt được khi người sắp lịch đã bật học sớm, và chỉ sân thô, sa hình.
    const tcfg = await this.theory.config(), pcfg = await this.sessions.practiceConfig(), early = (st.data as any)?.practiceEarly === true || earlyByDays(tcfg, (st.data as any)?.theory, nowVN());
    const pa = practiceAccess(tcfg, st.licenseClass, (st.data as any)?.theory, early, nowVN());
    // R1: hồ sơ chưa có lịch lý thuyết trong hệ thống thì chưa mở link thực hành (trừ khi trung tâm cho học sớm); cài đặt 'mo' giữ cách cũ.
    const acc = pa.unscheduled && pcfg.chuaCoLichLyThuyet === 'dong' && !early ? 'blocked' : pa.access, earlyDat = pcfg.earlyDat;
    // Học viên vừa đổi buổi qua Zalo: mục của loại buổi đó được chọn lại, không bị quy tắc điều kiện khóa (mốc hết hạn theo ngày, hồ sơ.doiBuoi)
    const doiOv = new Set(Object.entries(((st.data as any)?.doiBuoi ?? {}) as Record<string, string>).filter(([, den]) => String(den) >= nowVN().date).map(([k]) => k));
    if (opts.allowCat) doiOv.add(opts.allowCat);
    if (testOpensDat(await this.testEnv.get(), studentId)) doiOv.add(DAT);   // Môi trường thử → "Mở DAT để thử": bỏ điều kiện mở DAT cho riêng hồ sơ thử này
    /* Sân thô, sa hình tự mở sau buổi lý thuyết đầu `earlyAfterDays` ngày (không cần học xong lý thuyết): báo đúng ngày mở */
    const th0 = (st.data as any)?.theory, ngayMo = acc === 'blocked' && !pa.unscheduled ? sanThoMoTu(tcfg, th0) ?? '' : '';
    const moLabel: Record<string, string> = { san_tho: 'Sân thô', sa_hinh: 'Sa hình' };
    /* Khóa một mục: ly_do = lý do (không kèm tiến độ), tien_do = câu tiến độ; note giữ cách ghép cũ "lý do — Tiến độ: …" cho giao diện */
    const lock = (it: any, ly: string, extra: Record<string, any> = {}) => ({ ...it, ...extra, status: 'locked', ly_do: ly, tien_do: it.note || '', note: ly + (it.note ? ` — Tiến độ: ${it.note}` : '') });
    /* R7: link DAT chỉ mở khi đủ MỌI điều kiện: xong lý thuyết; đủ số buổi sân thô bắt buộc (4; cài đặt datCanXongSanTho; miễn sân thô hoặc đã chuyển DAT thì không xét); mục học online treo giờ (nếu có) được nhân viên xác nhận. Lý do liệt kê đủ các điều kiện còn thiếu. */
    let datWhy = '';
    if (items[DAT] && items[DAT].status !== 'done' && items[DAT].status !== 'full' && !doiOv.has(DAT)) {
      const thieu: string[] = [];
      if (acc !== 'full') thieu.push('học xong lý thuyết');
      const stItems = pr.items.filter((x) => x.row.loai === SAN_THO), registered = stItems.some((x) => x.value > 0) || (planned[SAN_THO]?.sessions ?? 0) > 0;
      const stThieu = stItems.find((x) => !duSanTho(x) && (x.row.bat_buoc || registered));
      if (pcfg.datCanXongSanTho && stThieu && wantSanTho !== 'no' && !chuyenDat) thieu.push(`học đủ ${stThieu.row.so_luong} buổi sân thô (đã học ${String(Math.round(stThieu.value * 10) / 10).replace('.', ',')} buổi)`);
      const onl = pr.items.find((x) => x.row.loai === 'ly_thuyet_online' && !x.ok);
      if (onl) thieu.push(`hoàn thành học lý thuyết online (treo giờ)${onl.row.don_vi === 'gio' ? ` đủ ${onl.row.so_luong} giờ` : ''}`);
      datWhy = thieu.length === 1 ? `Cần ${thieu[0]} trước khi đăng ký DAT.` : thieu.length ? `Để đăng ký DAT cần: ${thieu.join('; ')}.` : '';
    }
    if (acc !== 'full') for (const [cat, it] of Object.entries(items)) if (!categoryAllowed(acc, cat, earlyDat) && !doiOv.has(cat)) items[cat] = lock(it, cat === DAT && datWhy ? datWhy : ngayMo && moLabel[cat] ? `Anh/chị học xong ${tcfg.sessions} buổi lý thuyết thì mới đăng ký ${moLabel[cat].toLowerCase()}, dự kiến từ ngày ${ngayMo.split('-').reverse().join('/')}.` : acc === 'blocked' ? 'Cần học xong lý thuyết (hoặc nhờ trung tâm cho học thực hành sớm) mới đặt được giờ thực hành.' : 'Cần học xong lý thuyết mới đặt được giờ này. Trong lúc học lý thuyết chỉ đặt được sân thô và sa hình.', ngayMo && moLabel[cat] ? { ngay_mo: ngayMo } : {});
    if (items[DAT]?.status === 'open' && datWhy) items[DAT] = lock(items[DAT], datWhy);
    // Đã đăng ký DAT: học viên không tự chọn thêm sân thô (buổi đã có vẫn giữ và vẫn đổi được; nhân viên vẫn xếp tay được)
    if (items[SAN_THO] && chuyenDat && !doiOv.has(SAN_THO)) items[SAN_THO] = { ...items[SAN_THO], status: 'locked', ly_do: CAU_DA_CHUYEN_DAT, tien_do: items[SAN_THO].note || '', note: CAU_DA_CHUYEN_DAT, da_chuyen_dat: true };
    return { error: '', items };
  }

  /* ---------- giữ chỗ các đề nghị đang chờ ---------- */
  async holdRows(db: any, date: string, excludeRequest = 0): Promise<RowSession[]> {
    const reqs = await db.request.findMany({ where: { requestType: { in: ['booking', 'reschedule'] }, status: 'pending', dateFrom: dateToDb(date), ...(excludeRequest ? { id: { not: excludeRequest } } : {}) } });
    const out: RowSession[] = [];
    for (const r of reqs) {
      const p = r.proposedData as any; if (!p?.to || !isSlotProposal(p)) continue;
      const st = await db.student.findUnique({ where: { id: r.studentId }, select: { classId: true } });
      out.push({ id: -r.id, label: '', date, classId: p.lop_id ?? st?.classId ?? null, teacherId: p.to.giao_vien_id, vehicleId: p.to.xe_id, start: p.to.gio_bat_dau, end: p.to.gio_ket_thuc, room: null, studentId: r.studentId, participants: [r.studentId], excluded: [], guests: [], attended: [] });
    }
    return out;
  }

  /** Kiểm tra 1 khung (giáo viên, xe, ngày, giờ) cho học viên: lỗi nếu không dùng được. */
  /** Buổi ghép có sẵn đúng khung (thầy, xe, ngày, giờ) và số chỗ còn lại (trừ cả các đề nghị đang chờ cho cùng khung). DAT: chỉ ghép người cùng hạng, cùng loại số. */
  async groupSlot(db: any, s: Slot, category: string, studentId: number, excludeRequest = 0) {
    const cfg = await this.sessions.practiceConfig(), max = category === DAT ? cfg.datMax : cfg.sanThoMax;
    const none = { group: null as any, holdIds: [] as number[], holdStudents: [] as number[], seats: 0, max };
    if (category === DAT && max < 2) return none;
    const group = (await this.sessions.sanThoGroups(db, { from: s.date, to: s.date, teacherId: s.teacher, vehicleId: s.vehicle, start: s.start, end: s.end }, category))[0] ?? null;
    const holds = (await db.request.findMany({ where: { requestType: 'booking', status: 'pending', dateFrom: dateToDb(s.date), ...(excludeRequest ? { id: { not: excludeRequest } } : {}) } }))
      .filter((r: any) => { const p = r.proposedData as any; return p?.hang_muc === category && p.to?.giao_vien_id === s.teacher && p.to?.xe_id === s.vehicle && p.to?.gio_bat_dau === s.start && p.to?.gio_ket_thuc === s.end; });
    const taken = (group?.members.length ?? 0) + holds.length;
    if (category === DAT && taken) {
      const key = await this.sessions.datKeyOf(db, studentId);
      for (const id of [...(group?.members ?? []), ...holds.map((r: any) => r.studentId as number)]) if (id !== studentId && (await this.sessions.datKeyOf(db, id)) !== key) return none;   // khác hạng: coi như thầy đã bận
    }
    return { group, holdIds: holds.map((r: any) => r.id as number), holdStudents: holds.map((r: any) => r.studentId as number), seats: Math.max(0, max - taken), max };
  }

  /** Học viên TỰ chọn giờ: thầy phải nhận dạy buổi tối (nếu là buổi tối) và xe đúng loại số; người sắp lịch duyệt/xếp tay không bị chặn ở đây. */
  private async assertStudentPick(db: any, studentId: number, slot: Slot) {
    if (slot.end > EVENING_FROM && (await this.sessions.noEveningTeachers(db, [slot.teacher])).size) throw new BadRequestException('Khung giờ không còn phù hợp: giáo viên không nhận dạy buổi tối.');
    if (!gocReadable(slot.date)) throw new BadRequestException(CAU_CHUA_DOI_CHIEU);
    if (gocCarTaken(slot.vehicle, slot.teacher, slot.date, slot.start, slot.end)) throw new BadRequestException('Khung giờ không còn phù hợp: xe đã dành cho giáo viên khác trong ngày.');
    const xe = await db.vehicle.findUnique({ where: { id: slot.vehicle } });
    if (xe && !gearOk(await this.sessions.gearOf(db, studentId), isAutomatic(vehicleTraits(xe.vehicleType, xe.licenseClass).auto, xe.licenseClass))) throw new BadRequestException('Khung giờ không còn phù hợp: xe không đúng loại số bạn đăng ký học.');
  }

  /** Khung này đặt được ngay lúc này không: cùng hai bước kiểm tra với createBooking. */
  async datDuoc(studentId: number, slot: Slot, category: string): Promise<boolean> {
    if ((await this.checkSlot(this.prisma, studentId, slot, SETTINGS.leadMinutes, 0, 0, category)).length) return false;
    return this.assertStudentPick(this.prisma, studentId, slot).then(() => true, () => false);
  }

  async checkSlot(db: any, studentId: number, s: Slot, lead: number, excludeRequest = 0, excludeSession = 0, category = ''): Promise<string[]> {
    if (!isDate(s.date)) return ['Ngày không hợp lệ.'];
    if (toMinutes(s.end) <= toMinutes(s.start)) return ['Giờ không hợp lệ.'];
    if (ts(s.date, s.start) <= Date.now() + lead * 60_000) return [lead ? `Cần đặt trước giờ học ít nhất ${Math.floor(lead / 60)} giờ.` : 'Khung giờ đã qua.'];
    const st = await db.student.findUnique({ where: { id: studentId } });
    if (!st || !ACTIVE_FOR_TRAINING.includes(st.status)) return ['Hồ sơ chưa ở trạng thái đang học.'];
    const cls = st.classId ? await db.class.findUnique({ where: { id: st.classId } }) : null;
    const hang = cls?.licenseClass ?? st.licenseClass ?? null;   // hạng để kiểm tra thầy / xe: theo lớp, không lớp thì theo hạng học viên đăng ký
    const t = await db.staff.findUnique({ where: { id: s.teacher } });
    const issues = teacherIssues(t && { id: t.id, role: t.role, workStatus: t.workStatus, teacherType: t.teacherType, specialty: t.specialty, permitExpiry: dbToDate(t.permitExpiry) || null, employmentStart: dbToDate(t.employmentStart) || null, employmentEnd: dbToDate(t.employmentEnd) || null }, 'Thực hành', hang, s.date);
    const v = await db.vehicle.findUnique({ where: { id: s.vehicle } });
    const ve = vehicleErrors(v && { plateNumber: v.plateNumber, licenseClass: v.licenseClass, inspectionExpiry: dbToDate(v.inspectionExpiry) || null, insuranceExpiry: dbToDate(v.insuranceExpiry) || null, permitExpiry: dbToDate(v.permitExpiry) || null, trainingOff: (v.data as any)?.training_off === true, offRanges: offRangesOf((v.data as any)?.off_ranges) }, hang, s.date, s.start, s.end);
    const av = availabilityErrors(await this.sessions.slotsOfAuto(db, s.teacher, s.date), s.date, s.start, s.end);
    if (issues.length || ve.length || av.length) return [...new Set([...issues, ...ve, ...av])];
    if (joinsBooking(category)) {
      // Buổi ghép: cùng khung với buổi cùng hạng mục đã có / đề nghị đang chờ thì học chung, chỉ cần còn chỗ và học viên rảnh.
      const g = await this.groupSlot(db, s, category, studentId, excludeRequest), ten = category === DAT ? 'DAT' : 'sân thô';
      if (g.group || g.holdIds.length) {
        if (g.group?.members.includes(studentId) || g.holdStudents.includes(studentId)) return [`Bạn đã có trong buổi ${ten} này.`];
        if (g.seats <= 0) return [`Buổi ${ten} này đã đủ ${g.max} học viên.`];
        const rows = [...(await this.sessions.dayRows(db, s.date, g.group?.id ?? excludeSession)), ...(await this.holdRows(db, s.date, excludeRequest)).filter((h) => !g.holdIds.includes(-h.id))];
        // có buổi sẵn: thầy/xe là của buổi đó; chỉ có đề nghị đang chờ: thầy/xe vẫn phải rảnh với các buổi khác
        return sessionConflicts({ classId: cls?.id ?? null, teacherId: g.group ? null : s.teacher, vehicleId: g.group ? null : s.vehicle, date: s.date, start: s.start, end: s.end, studentIds: [studentId] }, [...rows, ...gocRows(s.date)], await this.sessions.studentsCtx(db, [studentId])).concat(g.group ? xeBanSheet(s) : []);
      }
    }
    const rows = [...(await this.sessions.dayRows(db, s.date, excludeSession)), ...(await this.holdRows(db, s.date, excludeRequest)), ...gocRows(s.date)];
    return sessionConflicts({ classId: cls?.id ?? null, teacherId: s.teacher, vehicleId: s.vehicle, date: s.date, start: s.start, end: s.end, studentIds: [studentId] }, rows, await this.sessions.studentsCtx(db, [studentId]));
  }

  /** Bảng giờ theo giáo viên cho 1 ngày: mỗi ô còn trống hoặc lý do không chọn được. source > 0: đổi giờ buổi đó. */
  async slots(u: AuthUser, q: { date: string; duration?: string; source?: string; hang_muc?: string; blocks?: { start: string; end: string }[]; until?: string }) {
    const studentId = u.entityId; const source = Number(q.source ?? 0);
    const today = nowVN().date, days = q.blocks ? SETTINGS.linkHorizonDays : SETTINGS.horizonDays, until = q.blocks && q.until && isDate(q.until) && q.until <= addDays(today, SETTINGS.horizonDays) ? q.until : addDays(today, days);   // link chọn theo tuần: tới hết tuần được chọn   // blocks = link riêng: xếp trước ít ngày hơn ứng dụng
    if (!isDate(q.date) || q.date < today || q.date > until) return { teachers: [], rows: [], slots: [], message: `Chỉ chọn được trong ${days} ngày tới.` };
    let duration = Number(q.duration ?? 0); let cur: any = null;
    if (source) {
      cur = await this.prisma.session.findUnique({ where: { id: source } });
      if (!cur || cur.studentId !== studentId || cur.type !== 'Thực hành' || dbToDate(cur.date) + cur.startTime <= today + toClock(nowVN().minutes)) return { teachers: [], rows: [], slots: [], message: 'Buổi này không còn đổi được (đã diễn ra, đã điểm danh hoặc không phải buổi của bạn).' };
      duration = toMinutes(cur.endTime) - toMinutes(cur.startTime);
    } else if (!q.blocks && !SETTINGS.durations.includes(duration)) return { teachers: [], rows: [], slots: [], message: 'Thời lượng không hợp lệ.' };
    const st = await this.prisma.student.findUnique({ where: { id: studentId } });
    const cls = st?.classId ? await this.prisma.class.findUnique({ where: { id: st.classId }, include: { teachers: true } }) : null;
    const hang = cls?.licenseClass ?? st?.licenseClass ?? null;
    const pool = new Set(cls ? ([cls.practiceTeacherId, ...cls.teachers.filter((t) => t.kind === 'th').map((t) => t.staffId)].filter(Boolean) as number[]) : []);   // không lớp: mọi thầy thực hành đang làm việc
    let teachers = await this.prisma.staff.findMany({ where: { AND: [TEACHER_STAFF], workStatus: 'Đang làm việc' }, orderBy: { fullName: 'asc' }, take: 40 });
    if (pool.size) teachers = teachers.filter((t) => pool.has(t.id));
    const allVehicles = await this.prisma.vehicle.findMany({ take: 40 }), vById = new Map(allVehicles.map((v) => [v.id, v]));
    const vOff = (v: { data?: unknown } | undefined, date: string, start: string, end: string) => !!offHit({ offRanges: offRangesOf((v?.data as any)?.off_ranges) }, date, start, end);   // lịch tắt xe theo ngày/buổi
    const xeLoi = (v: (typeof allVehicles)[number], start?: string, end?: string) => vehicleErrors({ plateNumber: v.plateNumber, licenseClass: v.licenseClass, inspectionExpiry: dbToDate(v.inspectionExpiry) || null, insuranceExpiry: dbToDate(v.insuranceExpiry) || null, permitExpiry: dbToDate(v.permitExpiry) || null, trainingOff: (v.data as any)?.training_off === true, offRanges: offRangesOf((v.data as any)?.off_ranges) }, hang, q.date, start, end);
    const vehicles = allVehicles.filter((v) => !xeLoi(v).length);
    // học viên số sàn không tự xếp vào xe số tự động và ngược lại (người sắp lịch xếp tay thì không bị chặn)
    const gear = await this.sessions.gearOf(this.prisma, studentId);
    const before = vehicles.length;
    for (let i = vehicles.length - 1; i >= 0; i--) if (!gearOk(gear, isAutomatic(vehicleTraits(vehicles[i].vehicleType, vehicles[i].licenseClass).auto, vehicles[i].licenseClass))) vehicles.splice(i, 1);
    if (before && !vehicles.length) return { teachers: [], rows: [], slots: [], message: `Hiện chưa có xe số ${gear === 'auto' ? 'tự động' : 'sàn'} phù hợp để đặt giờ. Vui lòng liên hệ trung tâm.` };
    if (!teachers.length || !vehicles.length) return { teachers: [], rows: [], slots: [], message: 'Hiện chưa có giáo viên hoặc xe phù hợp để đặt giờ.' };
    // Đối chiếu lịch làm việc chung (nếu bật) trước khi mời: không đọc được thì không mời giờ nào, tránh mời nhầm
    if (!(await freshGoc(60_000)) || !gocReadable(q.date)) return { teachers: [], rows: [], slots: [], message: CAU_CHUA_DOI_CHIEU };
    const rows = [...(await this.sessions.dayRows(this.prisma, q.date, source)), ...(await this.holdRows(this.prisma, q.date)), ...gocRows(q.date)];
    const ctx = await this.sessions.studentsCtx(this.prisma, [studentId]);
    const slotsBy = new Map<number, any[]>(), noEve = await this.sessions.noEveningTeachers(this.prisma, teachers.map((t) => t.id));   // học viên tự chọn: thầy không dạy tối không hiện buổi tối
    for (const t of teachers) slotsBy.set(t.id, [...(await this.sessions.slotsOfAuto(this.prisma, t.id, q.date)), ...(noEve.has(t.id) ? [eveningOffSlot(q.date)] : [])]);
    const out = { teachers: teachers.map((t) => ({ id: t.id, name: t.fullName })), rows: [] as any[], slots: [] as any[], message: '' };
    const now = Date.now() + SETTINGS.leadMinutes * 60_000;
    // Sân thô: buổi nhóm đã có cùng khung giờ còn chỗ → cho chọn để ghép (giáo viên/xe theo buổi đó).
    const groups = new Map<string, { vehicle: number; plate: string; seats: number; sessionId: number; den?: string; lech?: boolean }>();
    // DAT: xe chạy về một tỉnh. Người thứ hai chỉ thấy buổi cùng tỉnh với mình; không có buổi nào cùng tỉnh thì cho chọn buổi đi tỉnh mặc định, kèm cờ lệch điểm đến.
    const rc = q.hang_muc === DAT && st ? await ruocCfg(this.prisma) : null, denToi = rc ? tinhOf(diemDenCua(st!, rc).den, rc) : '';
    const joinCat = q.hang_muc === SAN_THO || (q.hang_muc === DAT && q.blocks) ? String(q.hang_muc) : '';   // DAT chỉ ghép qua link (khối giờ cố định)
    if (joinCat && !source) {
      for (const g of await this.sessions.sanThoGroups(this.prisma, { from: q.date, to: q.date }, joinCat)) {
        if (g.members.includes(studentId) || !g.teacherId || !g.vehicleId) continue;
        const gv = vById.get(g.vehicleId); if (gv && !gearOk(gear, isAutomatic(vehicleTraits(gv.vehicleType, gv.licenseClass).auto, gv.licenseClass))) continue;   // buổi nhóm đi xe khác loại số
        const info = await this.groupSlot(this.prisma, { teacher: g.teacherId, vehicle: g.vehicleId, date: q.date, start: g.startTime, end: g.endTime }, joinCat, studentId);
        if (info.seats > 0 && !vOff(vById.get(g.vehicleId), q.date, g.startTime, g.endTime)) groups.set(`${g.teacherId}|${g.startTime}|${g.endTime}`, { vehicle: g.vehicleId, plate: g.vehicle?.plateNumber ?? '', seats: info.seats, sessionId: g.id, ...(rc ? { den: tinhOf(g.destination, rc) } : {}) });
      }
      if (rc) {
        const cung = [...groups.values()].some((g) => g.den === denToi);
        for (const [k, g] of groups) if (g.den !== denToi) { if (!cung && g.den === rc.diemDenMacDinh) g.lech = true; else groups.delete(k); }
      }
    }
    const teachIssues = (t: any, start: string, end: string): string[] => {
      const base = teacherIssues({ id: t.id, role: t.role, workStatus: t.workStatus, teacherType: t.teacherType, specialty: t.specialty, permitExpiry: dbToDate(t.permitExpiry) || null, employmentStart: dbToDate(t.employmentStart) || null, employmentEnd: dbToDate(t.employmentEnd) || null }, 'Thực hành', hang, q.date);
      if (base.length) return base.map((x) => x.startsWith('Chuyên môn giáo viên') ? 'Không dạy thực hành: giáo viên chỉ phụ trách lý thuyết' : x.startsWith('Chuyên môn phải') ? `Không dạy hạng ${hang}: hồ sơ giáo viên chưa khai báo hạng này` : x.includes('tạm ngưng') ? 'Tạm ngưng: giáo viên đang tạm ngưng/ngừng công tác' : x.includes('hết hạn') ? 'Hết hạn giấy phép dạy thực hành tại ngày học' : x.includes('ngoài thời gian') ? 'Ngoài thời gian công tác của giáo viên' : 'Không dạy: giáo viên không khả dụng');
      return availabilityErrors(slotsBy.get(t.id)!, q.date, start, end).map((x) => x.includes('ngoài khung') ? 'Ngoài giờ nhận dạy: giáo viên chỉ nhận dạy trong khung đã khai báo' : x.includes('bận') ? 'Bận: giáo viên đang có lịch khác trên Google Sheet' : 'Nghỉ: giáo viên có lịch nghỉ/không nhận dạy giờ này');
    };
    // các khung giờ của bảng: lưới theo thời lượng đã chọn + khung của từng buổi sân thô chung còn chỗ (để học viên thấy và ghép được)
    const windows: { start: string; end: string }[] = q.blocks ? q.blocks.map((b) => ({ start: b.start, end: b.end })) : [];   // blocks: chỉ các khối giờ cố định (sân thô qua link)
    if (!q.blocks) for (let m = toMinutes(SETTINGS.dayStart); m + duration <= toMinutes(SETTINGS.dayEnd); m += SETTINGS.step) windows.push({ start: toClock(m), end: toClock(m + duration) });
    if (!q.blocks) for (const k of groups.keys()) { const [, gs, ge] = k.split('|'); if (!windows.some((w) => w.start === gs && w.end === ge)) windows.push({ start: gs, end: ge }); }
    windows.sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
    for (const { start, end } of windows) {
      if (ts(q.date, start) <= now) continue;
      const row: any = { start, end, cells: {} };
      // Khối giờ cố định (sân thô qua link): mỗi thầy được gợi ý một xe KHÁC nhau (và không lấy xe của nhóm đã có), để nhiều người đăng ký cùng lúc không đụng nhau ở cùng một xe
      const taken = new Set<number>(); if (q.blocks) for (const [k, g] of groups) if (k.endsWith(`|${start}|${end}`)) taken.add(g.vehicle);
      for (const t of teachers) {
        const cell: any = { ok: false, reason: '' };
        const base = { classId: cls?.id ?? null, teacherId: t.id, date: q.date, start, end, studentIds: [studentId] };
        const grp = groups.get(`${t.id}|${start}|${end}`), gv = grp && vById.get(grp.vehicle);
        // Buổi nhóm: thầy và xe vẫn phải đủ điều kiện với chính học viên này, đúng như lúc đặt (checkSlot), để không mời rồi lại từ chối
        if (grp && gv && !teachIssues(t, start, end).length && !xeLoi(gv, start, end).length && !xeBanSheet({ vehicle: gv.id, teacher: t.id, date: q.date, start, end }).length && !gocCarTaken(gv.id, t.id, q.date, start, end)) {
          const rowsNoGroup = rows.filter((x) => x.id !== grp.sessionId);
          if (!sessionConflicts({ ...base, teacherId: null, vehicleId: null }, rowsNoGroup, ctx).length) {
            cell.ok = true; cell.vehicle = grp.vehicle; cell.vehicle_name = `${grp.plate} · ghép nhóm, còn ${grp.seats} chỗ`; cell.night = false; cell.group = true; cell.seats = grp.seats;
            out.slots.push({ teacher: t.id, teacher_name: t.fullName, vehicle: grp.vehicle, vehicle_name: cell.vehicle_name, date: q.date, start, end, night: false, group: true, ...(rc ? { diem_den: grp.den, lech_diem_den: !!grp.lech } : {}) });
            row.cells[t.id] = cell; continue;
          }
        }
        if (cur && dbToDate(cur.date) === q.date && cur.startTime === start && cur.teacherId === t.id) cell.reason = 'Giờ hiện tại';
        else if (sessionConflicts({ ...base, teacherId: null, vehicleId: null }, rows, ctx).length) cell.reason = 'Bạn đã có lịch';
        else if (sessionConflicts({ ...base, vehicleId: null }, rows, ctx).length) cell.reason = 'GV có lịch dạy';
        else if (teachIssues(t, start, end).length) cell.reason = teachIssues(t, start, end)[0];
        else {
          cell.reason = 'Hết xe';
          const rieng = gocCarsOf(t.id, q.date), theoThay = rieng.length ? [...vehicles].sort((a, b) => Number(rieng.includes(b.id)) - Number(rieng.includes(a.id))) : vehicles;   // xe ghi cho thầy hôm đó dùng trước
          for (const v of theoThay) if (!(q.blocks && taken.has(v.id)) && !vOff(v, q.date, start, end) && !gocCarTaken(v.id, t.id, q.date, start, end) && !sessionConflicts({ ...base, vehicleId: v.id }, rows, ctx).length) {
            const night = nightFraction(start, end) > 0;
            cell.ok = true; cell.reason = ''; cell.vehicle = v.id; cell.vehicle_name = v.plateNumber; cell.night = night;
            out.slots.push({ teacher: t.id, teacher_name: t.fullName, vehicle: v.id, vehicle_name: v.plateNumber, date: q.date, start, end, night, ...(rc ? { diem_den: denToi, lech_diem_den: false } : {}) }); taken.add(v.id); break;
          }
        }
        row.cells[t.id] = cell;
      }
      out.rows.push(row);
    }
    if (!out.slots.length) out.message = 'Ngày này không còn khung giờ trống phù hợp. Hãy chọn ngày khác hoặc thời lượng ngắn hơn.';
    return out;
  }

  private async ownerOf(studentId: number): Promise<number> {
    const s = await this.prisma.student.findUnique({ where: { id: studentId }, select: { ownerId: true } });
    if (!s?.ownerId) return 0;
    const o = await this.prisma.staff.findUnique({ where: { id: s.ownerId } });
    return o && o.role === 'sap_lich' && o.workStatus === 'Đang làm việc' ? o.id : 0;
  }
  private slotLabel = async (to: any) => `${to.ngay.split('-').reverse().join('/')} · ${to.gio_bat_dau}–${to.gio_ket_thuc} · GV ${(await this.prisma.staff.findUnique({ where: { id: to.giao_vien_id } }))?.fullName ?? ''} · Xe ${(await this.prisma.vehicle.findUnique({ where: { id: to.xe_id } }))?.plateNumber ?? ''}`;

  /* ---------- gửi đề nghị ---------- */
  async createBooking(u: AuthUser, body: { hangMuc: string; slot: string; reason?: string }, opts: { maxPending?: number; auto?: boolean; excludeSessionId?: number; allowCat?: string; zalo?: boolean } = {}) {
    if (!isStudent(u)) throw new ForbiddenException('Chỉ học viên gửi yêu cầu.');
    const sid = u.entityId; const slot = parseSlot(body.slot);
    if (!(await freshGoc(20_000))) throw new BadRequestException(CAU_CHUA_DOI_CHIEU);   // đọc lại lịch làm việc chung ngay trước khi đặt
    const id = await this.sessions.withLock(async (tx) => {
      const state = await this.items(sid, { excludeSessionId: opts.excludeSessionId, allowCat: opts.allowCat });
      if (state.error) throw new BadRequestException(state.error);
      const item = state.items[body.hangMuc];
      if (!item) throw new BadRequestException('Chương trình học của bạn không có nội dung này. Cần thay đổi xin liên hệ trung tâm.');
      if (item.status !== 'open') throw new BadRequestException(item.status === 'full' ? 'Bạn đã xếp đủ buổi cho nội dung này, không cần đăng ký thêm.' : item.status === 'done' ? 'Bạn đã học đủ nội dung này.' : item.note);
      const pending = await tx.request.count({ where: { studentId: sid, requestType: 'booking', status: 'pending' } });
      if (pending >= (opts.maxPending ?? SETTINGS.maxPending)) throw new BadRequestException(`Bạn đang có ${pending} đề nghị chờ duyệt. Hãy chờ duyệt xong hoặc rút bớt rồi đặt thêm.`);
      if (!SETTINGS.durations.includes(toMinutes(slot.end) - toMinutes(slot.start))) throw new BadRequestException('Thời lượng buổi học không hợp lệ.');
      const errors = await this.checkSlot(tx, sid, slot, SETTINGS.leadMinutes, 0, 0, body.hangMuc);
      if (errors.length) throw new BadRequestException('Khung giờ không còn phù hợp: ' + errors.join(' '));
      const st = await tx.student.findUnique({ where: { id: sid } });
      await this.assertStudentPick(tx, sid, slot);
      const owner = await this.ownerOf(sid);
      const p = newProposal('book', { hang_muc: body.hangMuc, noi_dung: item.name, lop_id: st!.classId, ...(opts.auto ? { auto: true } : {}), ...(opts.zalo ? { zalo: true } : {}), teacher: slot.teacher, to: { ngay: slot.date, gio_bat_dau: slot.start, gio_ket_thuc: slot.end, giao_vien_id: slot.teacher, xe_id: slot.vehicle } }, new Date().toISOString(), owner);
      const r = await tx.request.create({ data: { studentId: sid, requestType: 'booking', dateFrom: dateToDb(slot.date), dateTo: dateToDb(slot.date), reason: String(body.reason ?? '').trim() || `Học viên tự chọn giờ: ${item.name}`, status: 'pending', proposedData: p } });
      return { id: r.id, p, owner, item };
    });
    const label = await this.slotLabel(id.p.to);
    if (opts.auto) { /* tự xếp: không gửi tin chờ duyệt; kết quả báo ngay trên trang đăng ký */ }
    else if (id.owner) { await this.notify.send('sap_lich', id.owner, 'request', 'Học viên đặt giờ thực hành chờ bạn duyệt', `${u.name} · ${id.item.name}: ${label}`, `sb4-${id.id}-scheduler`); await this.notify.send('hoc_vien', sid, 'request', 'Đã gửi đề nghị đặt giờ học', 'Chờ người phụ trách lịch học duyệt: ' + label, `sb4-${id.id}-sent`); }
    else { await this.notify.send('giao_vien', slot.teacher, 'request', 'Học viên đặt giờ thực hành chờ bạn duyệt', `${u.name} · ${id.item.name}: ${label}`, `sb4-${id.id}-teacher`); await this.notify.send('hoc_vien', sid, 'request', 'Đã gửi đề nghị đặt giờ học', 'Chờ giáo viên duyệt rồi quản lý duyệt: ' + label, `sb4-${id.id}-sent`); }
    return { id: id.id };
  }

  async createMove(u: AuthUser, body: { sourceSessionId: number; slot: string; reason?: string }) {
    if (!isStudent(u)) throw new ForbiddenException('Chỉ học viên gửi yêu cầu.');
    const sid = u.entityId; const slot = parseSlot(body.slot); const src = Number(body.sourceSessionId);
    if (!(await freshGoc(20_000))) throw new BadRequestException(CAU_CHUA_DOI_CHIEU);
    const r = await this.sessions.withLock(async (tx) => {
      const cur = await tx.session.findUnique({ where: { id: src } });
      if (!cur || cur.studentId !== sid || cur.type !== 'Thực hành' || (await tx.attendance.count({ where: { sessionId: src } })) || ts(dbToDate(cur.date), cur.startTime) <= Date.now()) throw new BadRequestException('Chỉ đổi được buổi thực hành của chính bạn chưa diễn ra và chưa điểm danh.');
      if (toMinutes(slot.end) - toMinutes(slot.start) !== toMinutes(cur.endTime) - toMinutes(cur.startTime)) throw new BadRequestException('Thời lượng buổi mới phải bằng buổi hiện tại.');
      for (const q of await tx.request.findMany({ where: { studentId: sid, requestType: 'reschedule', status: 'pending' } })) if ((q.proposedData as any)?.source_session_id === src) throw new BadRequestException('Buổi học này đã có yêu cầu đổi đang chờ duyệt.');
      const errors = await this.checkSlot(tx, sid, slot, SETTINGS.leadMinutes, 0, src);
      if (errors.length) throw new BadRequestException('Khung giờ không còn phù hợp: ' + errors.join(' '));
      await this.assertStudentPick(tx, sid, slot);
      const owner = await this.ownerOf(sid);
      const p = newProposal('move', { source_session_id: src, source_teacher: cur.teacherId, target_teacher: slot.teacher,
        from: { ngay: dbToDate(cur.date), gio_bat_dau: cur.startTime, gio_ket_thuc: cur.endTime, giao_vien_id: cur.teacherId, xe_id: cur.vehicleId }, to: { ngay: slot.date, gio_bat_dau: slot.start, gio_ket_thuc: slot.end, giao_vien_id: slot.teacher, xe_id: slot.vehicle } }, new Date().toISOString(), owner);
      const row = await tx.request.create({ data: { studentId: sid, requestType: 'reschedule', dateFrom: dateToDb(slot.date), dateTo: dateToDb(slot.date), reason: String(body.reason ?? '').trim() || 'Học viên đổi giờ học trên lịch.', status: 'pending', proposedData: p } });
      return { id: row.id, owner, p };
    });
    if (r.owner) await this.notify.send('sap_lich', r.owner, 'request', 'Học viên đề nghị đổi giờ thực hành', `${u.name}: ${r.p.from.ngay} ${r.p.from.gio_bat_dau} → ${await this.slotLabel(r.p.to)}`, `rs3-${r.id}-scheduler`);
    else await this.notify.send('giao_vien', r.p.source_teacher, 'request', 'Đề nghị đổi lịch thực hành chờ duyệt', `${u.name}: ${r.p.from.ngay} ${r.p.from.gio_bat_dau} → ${await this.slotLabel(r.p.to)}`, `rs3-${r.id}-teacher_source`);
    return { id: r.id };
  }

  /* ---------- xem / duyệt ---------- */
  stages(p: any): string[] { return stagesOf(normalize(p)!); }
  canReview(u: AuthUser, r: { status: string }, p: any): boolean {
    const n = normalize(p);
    return !!n && !isStudent(u) && canReviewStage(n, r.status === 'pending', { admin: isAdmin(u), scheduler: isScheduler(u), teacher: u.role === 'giao_vien', staffId: u.entityId });
  }
  statusLabel(r: { status: string }, p: any) { const n = normalize(p); return r.status === 'pending' ? (n && stageLabel(n.kind, n.approval_stage)) ?? 'Chờ duyệt' : ({ approved: 'Đã duyệt', rejected: 'Từ chối', withdrawn: 'Đã rút', infeasible: 'Không thể thực hiện' } as any)[r.status] ?? r.status; }

  private shape(r: any, u: AuthUser) {
    const p = normalize(r.proposedData)!;
    return { id: r.id, kind: r.requestType === 'booking' ? 'book' : 'move', studentId: r.studentId, studentName: r.student?.fullName ?? '', status: r.status, statusLabel: this.statusLabel(r, p), stage: p.approval_stage, to: p.to, from: p.from ?? null, content: p.noi_dung ?? null, category: p.hang_muc ?? null,
      teacherIds: [...new Set([p.teacher, p.source_teacher, p.target_teacher].filter(Boolean))], owner: p.owner ?? null, reason: r.reason, adminNote: r.adminNote, history: p.history ?? [], infeasible: p.infeasible ?? null, canReview: this.canReview(u, r, p), sessionId: r.makeupSessionId };
  }
  private visible(u: AuthUser, p: any) { return isAdmin(u) || (p.owner && p.owner === u.entityId) || [p.teacher, p.source_teacher, p.target_teacher].includes(u.entityId); }

  /** Gắn tên giáo viên/xe của khung giờ đề nghị (hiển thị trên lịch duyệt). */
  private async decorate(list: any[], choNhanVien = false) {
    const staff = new Map((await this.prisma.staff.findMany({ select: { id: true, fullName: true } })).map((x) => [x.id, x.fullName])), veh = new Map((await this.prisma.vehicle.findMany({ select: { id: true, plateNumber: true, name: true } })).map((x) => [x.id, choNhanVien ? xeLabel(x) : x.plateNumber]));
    return list.map((e) => ({ ...e, toTeacher: staff.get(e.to?.giao_vien_id) ?? '', toVehicle: veh.get(e.to?.xe_id) ?? '' }));
  }

  /** Dữ liệu cho panel tự đặt/đổi giờ trên Lịch tuần của học viên (port của sb_panel_config). */
  async panel(u: AuthUser) {
    if (!isStudent(u)) throw new ForbiddenException('Dành cho học viên.');
    const sid = u.entityId, today = nowVN().date, until = addDays(today, SETTINGS.horizonDays);
    const state = await this.items(sid), mine = await this.decorate(await this.mine(u));
    const busy: Record<string, string[]> = {};
    for (const x of await this.sessions.list(u, { from: today, to: until })) (busy[x.date] ??= []).push(`${x.start} ${x.content || x.type}`);
    for (const m of mine) if (m.status === 'pending') (busy[m.to.ngay] ??= []).push(`${m.to.gio_bat_dau} (chờ duyệt${m.kind === 'move' ? ', đổi lịch' : ''}) ${m.kind === 'book' ? m.content : ''}`);
    const pendingMove = new Set<number>();
    for (const r of await this.prisma.request.findMany({ where: { studentId: sid, requestType: 'reschedule', status: 'pending' } })) pendingMove.add((r.proposedData as any)?.source_session_id);
    const names = new Map((await this.prisma.staff.findMany({ select: { id: true, fullName: true } })).map((x) => [x.id, x.fullName]));
    const moves: Record<number, { label: string; date: string; minutes: number }> = {};
    for (const x of await this.prisma.session.findMany({ where: { studentId: sid, type: 'Thực hành', date: { gte: dateToDb(today) }, attendance: { none: {} } }, orderBy: [{ date: 'asc' }, { startTime: 'asc' }] })) {
      const date = dbToDate(x.date);
      if (pendingMove.has(x.id) || ts(date, x.startTime) <= Date.now()) continue;
      moves[x.id] = { label: `${date.split('-').reverse().join('/')} · ${x.startTime}–${x.endTime} · ${x.content || 'Thực hành'} · GV ${names.get(x.teacherId ?? 0) ?? ''}`, date, minutes: toMinutes(x.endTime) - toMinutes(x.startTime) };
    }
    return { items: state.items, error: state.error, busy, today, until, durations: SETTINGS.durations, default_duration: SETTINGS.defaultDuration, moves, lead_hours: Math.round(SETTINGS.leadMinutes / 6) / 10, mine };
  }
  async mine(u: AuthUser) { const rows = await this.prisma.request.findMany({ where: { studentId: u.entityId, requestType: { in: ['booking', 'reschedule'] } }, orderBy: { id: 'desc' }, take: 30, include: { student: { select: { fullName: true } } } }); return rows.filter((r) => isSlotProposal(r.proposedData)).map((r) => this.shape(r, u)); }
  async between(u: AuthUser, q: { from: string; to: string; teacherId?: string }) {
    if (!isDate(q.from) || !isDate(q.to)) throw new BadRequestException('Khoảng ngày không hợp lệ.');
    const rows = await this.prisma.request.findMany({ where: { requestType: { in: ['booking', 'reschedule'] }, status: { not: 'withdrawn' }, dateFrom: { gte: dateToDb(q.from), lte: dateToDb(q.to) } }, orderBy: [{ dateFrom: 'asc' }, { id: 'asc' }], include: { student: { select: { fullName: true } } } });
    return this.decorate(rows.filter((r) => { const p = r.proposedData as any; return isSlotProposal(p) && this.visible(u, p) && (!q.teacherId || this.shape(r, u).teacherIds.includes(Number(q.teacherId))); }).map((r) => this.shape(r, u)), !isStudent(u));
  }
  async waiting(u: AuthUser) {
    const rows = await this.prisma.request.findMany({ where: { requestType: { in: ['booking', 'reschedule'] }, status: 'pending' }, orderBy: [{ dateFrom: 'asc' }, { id: 'asc' }], take: 300, include: { student: { select: { fullName: true } } } });
    return this.decorate(rows.filter((r) => isSlotProposal(r.proposedData) && this.canReview(u, r, r.proposedData)).map((r) => this.shape(r, u)), !isStudent(u));
  }

  /** Cho người duyệt: danh sách giáo viên / xe có thể đổi sang cho đề nghị đặt giờ này (ok = không trùng lịch, đủ điều kiện). */
  async options(u: AuthUser, id: number) {
    const r = await this.prisma.request.findUnique({ where: { id } });
    if (!r || !isSlotProposal(r.proposedData) || !this.canReview(u, r, r.proposedData)) throw new ForbiddenException('Bạn không phải người đang đến lượt duyệt hoặc đơn đã xử lý.');
    if (!isAdmin(u) && !isScheduler(u)) throw new ForbiddenException('Chỉ người sắp lịch hoặc quản trị được đổi giáo viên / xe.');
    const p = normalize(r.proposedData)!;
    if (p.kind !== 'book') return { current: null, teachers: [], vehicles: [] };
    const cur = p.to, base = { date: cur.ngay, start: cur.gio_bat_dau, end: cur.gio_ket_thuc };
    const check = (teacher: number, vehicle: number) => this.checkSlot(this.prisma, r.studentId, { teacher, vehicle, ...base }, 0, id, 0, p.hang_muc);
    const [ts, vs] = await Promise.all([this.prisma.staff.findMany({ where: { role: 'giao_vien', workStatus: 'Đang làm việc' }, select: { id: true, fullName: true }, orderBy: { fullName: 'asc' } }), this.prisma.vehicle.findMany({ select: { id: true, plateNumber: true, name: true }, orderBy: { plateNumber: 'asc' } })]);
    const teachers = await Promise.all(ts.map(async (t) => { const e = await check(t.id, cur.xe_id); return { id: t.id, name: t.fullName, ok: !e.length, why: e.join(' ') }; }));
    const vehicles = await Promise.all(vs.map(async (v) => { const e = await check(cur.giao_vien_id, v.id); return { id: v.id, name: xeLabel(v), ok: !e.length, why: e.join(' ') }; }));
    return { current: { teacher: cur.giao_vien_id, vehicle: cur.xe_id }, teachers, vehicles };
  }

  async review(u: AuthUser, id: number, body: { approve: boolean; stage: string; note?: string; teacherId?: number; vehicleId?: number }, opts: { silent?: boolean } = {}) {
    const note = String(body.note ?? '').trim();
    if (!body.approve && !note) throw new BadRequestException('Cần ghi ý kiến khi từ chối.');
    if (body.approve) await freshGoc(20_000);   // duyệt: đối chiếu bản mới nhất; không đọc được thì dùng bản gần nhất, không hủy đề nghị
    let moveCu: SessSnap | undefined;   // buổi gốc trước khi đổi giờ (cho tin xác nhận)
    const result = await this.sessions.withLock(async (tx) => {
      const r = await tx.request.findUnique({ where: { id } });
      if (!r) throw new NotFoundException('Không tìm thấy yêu cầu.');
      if (!isSlotProposal(r.proposedData) || !this.canReview(u, r, r.proposedData)) throw new ForbiddenException('Bạn không phải người đang đến lượt duyệt hoặc đơn đã xử lý.');
      const p = normalize(r.proposedData)!;
      if (canonicalStage(body.stage) !== p.approval_stage) throw new BadRequestException('Lượt duyệt đã thay đổi. Hãy tải lại trang.');
      const now = new Date().toISOString();
      // Người sắp lịch / quản trị đổi giáo viên hoặc xe của đề nghị đặt giờ trước khi duyệt: phải không trùng lịch như lúc học viên chọn.
      const newT = Number(body.teacherId) || 0, newV = Number(body.vehicleId) || 0;
      if (body.approve && p.kind === 'book' && ((newT && newT !== p.to.giao_vien_id) || (newV && newV !== p.to.xe_id))) {
        if (!isAdmin(u) && !isScheduler(u)) throw new ForbiddenException('Chỉ người sắp lịch hoặc quản trị được đổi giáo viên / xe.');
        const to = { ...p.to, giao_vien_id: newT || p.to.giao_vien_id, xe_id: newV || p.to.xe_id };
        const errs = await this.checkSlot(tx, r.studentId, { teacher: to.giao_vien_id, vehicle: to.xe_id, date: to.ngay, start: to.gio_bat_dau, end: to.gio_ket_thuc }, 0, id, 0, p.hang_muc);
        if (errs.length) throw new BadRequestException('Không đổi được giáo viên / xe vì: ' + errs.join(' '));
        const [ot, nt, ov, nv] = await Promise.all([tx.staff.findUnique({ where: { id: p.to.giao_vien_id } }), tx.staff.findUnique({ where: { id: to.giao_vien_id } }), tx.vehicle.findUnique({ where: { id: p.to.xe_id } }), tx.vehicle.findUnique({ where: { id: to.xe_id } })]);
        p.history.push({ at: now, event: 'Người duyệt đổi giáo viên / xe', note: `GV ${ot?.fullName ?? ''} → ${nt?.fullName ?? ''}; Xe ${ov?.plateNumber ?? ''} → ${nv?.plateNumber ?? ''}` });
        p.to = to; p.teacher = to.giao_vien_id;
      }
      const save = (status: string, extra: any = {}) => tx.request.update({ where: { id }, data: { status, proposedData: p as any, adminNote: note || null, handledBy: u.entityId, ...extra } });
      const out = advance(p, { approve: !!body.approve, admin: isAdmin(u), staffId: u.entityId, note, now });
      if (out.kind === 'rejected') { await save('rejected'); return { kind: 'rejected' as const, r, p }; }
      if (out.kind === 'next') { await save('pending'); return { kind: 'next' as const, r, p, next: out.next }; }
      // bước cuối: kiểm tra lại rồi ghi lịch chính thức
      const slot: Slot = { teacher: p.to.giao_vien_id, vehicle: p.to.xe_id, date: p.to.ngay, start: p.to.gio_bat_dau, end: p.to.gio_ket_thuc };
      const srcId = p.kind === 'move' ? p.source_session_id : 0;
      const infeasible = async (errors: string[]) => { p.approval_stage = 'infeasible'; p.infeasible = errors; p.history.push({ at: now, event: 'Không thể thực hiện', note: errors.join(' ') }); await save('infeasible'); return { kind: 'infeasible' as const, r, p, errors }; };
      const errors = await this.checkSlot(tx, r.studentId, slot, 0, id, srcId, p.kind === 'book' ? p.hang_muc : '');
      if (errors.length) return infeasible(errors);
      const st = await tx.student.findUnique({ where: { id: r.studentId } });
      let sessionId = 0;
      const joinTo = p.kind === 'book' && joinsBooking(p.hang_muc) ? (await this.groupSlot(tx, slot, p.hang_muc, r.studentId, id)).group : null;
      const datMates: number[] = joinTo && p.hang_muc === DAT ? joinTo.members : [];
      if (joinTo) {
        sessionId = await this.sessions.joinGroupTx(tx, u, joinTo.id, r.studentId);   // ghép vào buổi đã có
      } else if (p.kind === 'book') {
        const v = await this.sessions.validate(tx, u, { classId: p.lop_id ?? st!.classId, teacherId: slot.teacher, vehicleId: slot.vehicle, date: slot.date, startTime: slot.start, endTime: slot.end, type: 'Thực hành', category: p.hang_muc, content: p.noi_dung, studentId: r.studentId, requestId: id });
        sessionId = (await tx.session.create({ data: { ...v.data, participants: { create: v.participants } } })).id;
        if (p.hang_muc === DAT) await ganDiemDen(tx, { ids: [sessionId] });   // điểm đến theo tỉnh nơi ở của học viên
      } else {
        const cur = await tx.session.findUnique({ where: { id: srcId } });
        if (!cur || (await tx.attendance.count({ where: { sessionId: srcId } }))) return infeasible(['Lịch gốc đã thay đổi hoặc đã diễn ra sau khi gửi đề nghị.']);
        moveCu = snapOf(cur);
        const hist = Array.isArray(cur.history) ? (cur.history as any[]) : []; hist.push({ request_id: id, at: now, from: p.from, to: p.to, reason: r.reason });
        await tx.session.update({ where: { id: srcId }, data: { date: dateToDb(slot.date), startTime: slot.start, endTime: slot.end, teacherId: slot.teacher, vehicleId: slot.vehicle, history: hist } });
        sessionId = srcId;
      }
      p.approval_stage = 'complete'; p.session_id = sessionId; p.history.push({ at: now, event: 'Đã cập nhật lịch chính thức' });
      await save('approved', { makeupSessionId: sessionId });
      return { kind: 'done' as const, r, p, sessionId, datMates };
    });
    const { r, p } = result as { r: any; p: Proposal }; const label = p.to ? await this.slotLabel(p.to) : '';
    if (opts.silent && result.kind !== 'done') { /* tự xếp: nơi gọi tự xử lý, không gửi tin trung gian */ }
    else if (result.kind === 'rejected') await this.notify.send('hoc_vien', r.studentId, 'request', 'Đề nghị đặt/đổi giờ học bị từ chối', `${label}. ${note}`, `bk-${id}-no`);
    else if (result.kind === 'next') { const to = nextReviewer(p, result.next); await this.notify.send(to.role, to.id, 'request', 'Đề nghị đặt/đổi giờ học chờ duyệt', label, `bk-${id}-${result.next}`); }
    else if (result.kind === 'infeasible') await this.notify.send('hoc_vien', r.studentId, 'request', 'Không thể xếp giờ học đã chọn', `Khung giờ không còn khả dụng (${result.errors.join(' ')}). Bạn có thể chọn khung giờ khác.`, `bk-${id}-infeasible`);
    else { if (!(p as any).zalo) await this.notify.send('hoc_vien', r.studentId, 'schedule', 'Giờ học đã được xếp', 'Lịch chính thức: ' + label, `bk-${id}-done-hv`);   // đặt qua Zalo: n8n đã nhắn kết quả, không gửi lặp
      await this.notify.send('giao_vien', p.to.giao_vien_id, 'request', 'Có buổi thực hành mới', [label, await datChoThay(this.prisma, (result as any).sessionId).catch(() => '')].filter(Boolean).join('. '), `bk-${id}-done-gv`); }
    if (result.kind === 'done') for (const sid of result.datMates) await this.notify.send('hoc_vien', sid, 'schedule', 'Buổi DAT của bạn có thêm bạn học ghép', `${label}. Hai học viên chia nhau giờ chạy trong buổi.`, `bk-${id}-ghep-${sid}`).catch(() => false);
    if (result.kind === 'done') kickSheetSync();   // buổi mới thành chính thức → ghi sang Google Sheet (nếu đã bật)
    if (result.kind === 'done') { const s = await this.prisma.session.findUnique({ where: { id: (result as any).sessionId } }); if (s) emitLich({ suKien: p.kind === 'move' ? 'doi' : 'dang_ky', studentIds: [r.studentId], nguon: (p as any).zalo ? 'zalo' : (p as any).auto ? 'link' : 'nhan_vien', moi: snapOf(s), ...(moveCu ? { cu: moveCu } : {}) }); }   // tin xác nhận (nếu bật)
    await this.audit.log(u, 'review', 'dang-ky-lich', id);
    return { ok: true, result: result.kind, sessionId: (result as any).sessionId as number | undefined, errors: (result as any).errors as string[] | undefined };
  }

  /* ---------- tự xếp (link sân thô, công tắc "tự xếp luôn") ---------- */
  private readonly SYSTEM: AuthUser = { accountId: 0, role: 'admin', entityId: 0, name: 'Hệ thống (tự xếp)', username: 'tu-xep-link', superAdmin: false, modulePermissions: null };

  /** Duyệt thay người sắp lịch cho một đề nghị vừa tạo (qua đúng các bước và kiểm tra lại không trùng như duyệt tay). Không gửi tin trung gian. */
  async autoApprove(id: number): Promise<{ ok: boolean; sessionId?: number; errors?: string[] }> {
    try {
      for (let i = 0; i < 4; i++) {
        const r = await this.prisma.request.findUnique({ where: { id } });
        if (!r || r.status !== 'pending') break;
        const p = normalize(r.proposedData);
        if (!p) break;
        const out = await this.review(this.SYSTEM, id, { approve: true, stage: p.approval_stage, note: '' }, { silent: true });
        if (out.result === 'done') return { ok: true, sessionId: out.sessionId };
        if (out.result === 'infeasible') return { ok: false, errors: out.errors };
      }
    } catch (e: any) { await this.dropPending(id); return { ok: false, errors: [String(e?.message ?? 'Chưa duyệt được.')] }; }
    await this.dropPending(id);
    return { ok: false, errors: ['Chưa duyệt xong đề nghị.'] };
  }

  /** Tự xếp không thành: rút đề nghị đang chờ để không giữ chỗ và không chiếm hạn mức của học viên. */
  private async dropPending(id: number) { await this.prisma.request.updateMany({ where: { id, status: 'pending' }, data: { status: 'withdrawn' } }).catch(() => undefined); }

  private officeOnly(u: AuthUser) { if (!isAdmin(u) && !isScheduler(u)) throw new ForbiddenException('Chỉ người sắp lịch hoặc quản trị.'); }

  /** Các buổi sân thô hệ thống vừa tự xếp (từ hôm qua trở đi) cho người sắp lịch / quản trị xem lại. */
  async autoPlaced(u: AuthUser) {
    this.officeOnly(u);
    const today = nowVN().date;
    const rows = await this.prisma.request.findMany({ where: { requestType: 'booking', status: 'approved', dateFrom: { gte: dateToDb(addDays(today, -1)) }, proposedData: { path: '$.auto', equals: true } }, orderBy: [{ dateFrom: 'asc' }, { id: 'asc' }], take: 200, include: { student: { select: { fullName: true } } } });
    const sess = await this.prisma.session.findMany({ where: { id: { in: rows.map((r) => r.makeupSessionId ?? 0).filter(Boolean) as number[] } }, include: { teacher: { select: { fullName: true } }, vehicle: { select: { plateNumber: true, name: true } }, participants: { select: { studentId: true, kind: true } }, attendance: { select: { id: true } } } });
    const byId = new Map(sess.map((x: any) => [x.id, x]));
    return rows.map((r) => {
      const found: any = byId.get(r.makeupSessionId ?? 0), p: any = r.proposedData;
      const x: any = found && (found.studentId === r.studentId || membersOf(found).includes(r.studentId)) ? found : undefined;   // học viên không còn trong buổi = coi như buổi của họ đã hủy
      const date = x ? dbToDate(x.date) : p.to.ngay, start = x?.startTime ?? p.to.gio_bat_dau, end = x?.endTime ?? p.to.gio_ket_thuc;
      const members = x ? new Set<number>([...(x.studentId ? [x.studentId] : []), ...x.participants.filter((q: any) => q.kind === 'participant').map((q: any) => q.studentId)]).size : 0;
      return { id: r.id, studentId: r.studentId, studentName: r.student?.fullName ?? '', sessionId: x?.id ?? null, cancelled: !x, date, start, end, teacherId: x?.teacherId ?? null, teacherName: x?.teacher?.fullName ?? '', vehicleId: x?.vehicleId ?? null, vehicle: xeLabel(x?.vehicle), members, locked: !!x && (x.attendance.length > 0 || (ts(date, start) <= Date.now())), at: r.updatedAt };
    });
  }

  private async autoTarget(u: AuthUser, id: number) {
    this.officeOnly(u);
    const r = await this.prisma.request.findUnique({ where: { id } }), p: any = r?.proposedData;
    if (!r || r.requestType !== 'booking' || r.status !== 'approved' || p?.auto !== true || !r.makeupSessionId) throw new NotFoundException('Không tìm thấy buổi tự xếp này.');
    const s = await this.prisma.session.findUnique({ where: { id: r.makeupSessionId }, include: { participants: true, attendance: { select: { id: true } } } });
    if (!s) throw new BadRequestException('Buổi này đã bị hủy.');
    if (!membersOf(s).includes(r.studentId)) throw new BadRequestException('Học viên không còn trong buổi này (đã được chuyển hoặc bỏ). Xem lại ở trang Lịch học.');
    const date = dbToDate(s.date);
    if (s.attendance.length || ts(date, s.startTime) <= Date.now()) throw new BadRequestException('Buổi đã diễn ra hoặc đã điểm danh, không đổi được.');
    return { r, p, s, date };
  }

  /** Giáo viên / xe có thể đổi sang cho một buổi tự xếp (ok = không trùng lịch, đủ điều kiện). */
  async autoOptions(u: AuthUser, id: number) {
    const { r, s, date } = await this.autoTarget(u, id);
    const check = (teacher: number, vehicle: number) => this.checkSlot(this.prisma, r.studentId, { teacher, vehicle, date, start: s.startTime, end: s.endTime }, 0, 0, s.id, '');
    const [ts_, vs] = await Promise.all([this.prisma.staff.findMany({ where: { role: 'giao_vien', workStatus: 'Đang làm việc' }, select: { id: true, fullName: true }, orderBy: { fullName: 'asc' } }), this.prisma.vehicle.findMany({ select: { id: true, plateNumber: true, name: true }, orderBy: { plateNumber: 'asc' } })]);
    const teachers = await Promise.all(ts_.map(async (t) => { const e = await check(t.id, s.vehicleId ?? 0); return { id: t.id, name: t.fullName, ok: !e.length, why: e.join(' ') }; }));
    const vehicles = await Promise.all(vs.map(async (v) => { const e = await check(s.teacherId ?? 0, v.id); return { id: v.id, name: xeLabel(v), ok: !e.length, why: e.join(' ') }; }));
    return { current: { teacher: s.teacherId, vehicle: s.vehicleId }, teachers, vehicles };
  }

  /** Đổi giáo viên / xe của một buổi tự xếp (kiểm tra lại không trùng); báo học viên và hai thầy. */
  async autoChange(u: AuthUser, id: number, body: { teacherId?: number; vehicleId?: number }) {
    const { r, p, s, date } = await this.autoTarget(u, id);
    const teacher = Number(body.teacherId) || s.teacherId || 0, vehicle = Number(body.vehicleId) || s.vehicleId || 0;
    if (teacher === s.teacherId && vehicle === s.vehicleId) return { ok: true, changed: false };
    const old = { teacher: s.teacherId, vehicle: s.vehicleId };
    await this.sessions.withLock(async (tx) => {
      const errs = await this.checkSlot(tx, r.studentId, { teacher, vehicle, date, start: s.startTime, end: s.endTime }, 0, 0, s.id, '');
      if (errs.length) throw new BadRequestException('Không đổi được vì: ' + errs.join(' '));
      await tx.session.update({ where: { id: s.id }, data: { teacherId: teacher, vehicleId: vehicle } });
      const np: any = normalize(p) ?? p; np.to = { ...p.to, giao_vien_id: teacher, xe_id: vehicle }; np.teacher = teacher; np.history = [...(np.history ?? []), { at: new Date().toISOString(), event: 'Người sắp lịch đổi giáo viên / xe sau khi tự xếp' }];
      await tx.request.update({ where: { id }, data: { proposedData: np } });
    });
    const label = await this.slotLabel({ ngay: date, gio_bat_dau: s.startTime, gio_ket_thuc: s.endTime, giao_vien_id: teacher, xe_id: vehicle });
    const students = [...new Set<number>([...(s.studentId ? [s.studentId] : []), ...s.participants.filter((q: any) => q.kind === 'participant').map((q: any) => q.studentId)])];
    for (const sid of students) await this.notify.send('hoc_vien', sid, 'schedule', 'Thầy / xe buổi học đã đổi', 'Lịch chính thức: ' + label, `bk-${id}-chg-${teacher}-${vehicle}-${sid}`).catch(() => false);
    for (const t of new Set([teacher, old.teacher].filter(Boolean) as number[])) await this.notify.send('giao_vien', t, 'schedule', 'Lịch dạy có thay đổi', label, `bk-${id}-chg-t${t}-${teacher}-${vehicle}`).catch(() => false);
    kickSheetSync();
    await this.audit.log(u, 'update', 'dang-ky-lich', id, 'Đổi thầy / xe buổi tự xếp');
    return { ok: true, changed: true };
  }

  /** Hủy một buổi tự xếp (buổi riêng của học viên). Buổi ghép nhóm có người khác thì hủy ở trang Lịch học. */
  async autoCancel(u: AuthUser, id: number) {
    const { s } = await this.autoTarget(u, id);
    const others = new Set<number>([...(s.studentId ? [s.studentId] : []), ...s.participants.filter((q: any) => q.kind === 'participant').map((q: any) => q.studentId)]).size;
    if (others > 1) throw new BadRequestException('Buổi ghép nhóm có học viên khác. Hãy hủy hoặc đổi ở trang Lịch học để không ảnh hưởng người còn lại.');
    await this.sessions.remove(u, s.id);
    const r = await this.prisma.request.findUniqueOrThrow({ where: { id } }), np: any = normalize(r.proposedData) ?? r.proposedData;
    np.history = [...(np.history ?? []), { at: new Date().toISOString(), event: 'Người sắp lịch hủy buổi tự xếp' }];
    await this.prisma.request.update({ where: { id }, data: { status: 'withdrawn', proposedData: np } });
    kickSheetSync();
    return { ok: true };
  }

  async withdraw(u: AuthUser, id: number) {
    const r = await this.prisma.request.findUnique({ where: { id } });
    const p = r ? normalize(r.proposedData) : null;
    if (!r || !p || r.studentId !== u.entityId || r.status !== 'pending' || !isSlotProposal(p)) throw new BadRequestException('Yêu cầu không thể rút.');
    p.approval_stage = 'withdrawn'; p.history.push({ at: new Date().toISOString(), event: 'Học viên rút đề nghị' });
    await this.prisma.request.update({ where: { id }, data: { status: 'withdrawn', proposedData: p } });
    await this.audit.log(u, 'withdraw', 'dang-ky-lich', id);
    return { ok: true };
  }
}
