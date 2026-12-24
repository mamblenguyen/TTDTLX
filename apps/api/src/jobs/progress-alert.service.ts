import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { NotifyService } from '../common/notify.service';
import { SettingsService } from '../common/settings.service';
import { ProgressService } from '../common/progress.service';
import { TheoryService } from '../sessions/theory.service';
import { ProgressAlertConfig, parseHvIds } from '../common/notify-schedule';
import { AlertFacts, AlertIssue, PROGRESS_ALERT_TITLE, alertBucket, alertSignature, evaluateAlerts, remainText, staffDigestText, studentAlertText } from '../common/progress-alert';
import { practiceNeeds } from '../common/practice';
import { theoryFinished } from '../common/theory';
import { ACTIVE_FOR_TRAINING } from '../common/constants';
import { studentCanBeReminded } from '../common/notify-delivery';
import { addDays, dateToDb, dbToDate, isDate, nowVN } from '../common/time';
import { PRACTICE_CONFIG_KEY, normalizePracticeConfig } from '../common/practice';
import { normalizeN8nRules } from '../common/n8n-jobs';
import { inviteStreak } from '../common/week-streak';

const STATE_KEY = 'progress_alert_state';
const dataOf = (s: any): Record<string, any> => (s?.data && typeof s.data === 'object' && !Array.isArray(s.data) ? s.data : {});

export interface AlertRow { id: number; name: string; code: string; ownerId: number | null; ownerName: string; issues: AlertIssue[]; thieu: string[] }

/**
 * Cảnh báo học viên học thiếu / chậm tiến độ: tính từ dữ liệu thật (lịch lý thuyết, điểm danh, tiến độ theo chương trình),
 * báo học viên và người phụ trách (một tin gộp mỗi người). Mỗi học viên mỗi nhóm vấn đề chỉ báo một lần trong `lapLaiDays` ngày.
 */
@Injectable()
export class ProgressAlertService {
  private log = new Logger('ProgressAlert');
  constructor(private prisma: PrismaService, private notify: NotifyService, private settings: SettingsService, private progress: ProgressService, private theory: TheoryService) {}

  /** Học viên đang học và vấn đề tiến độ của từng người hôm nay (chỉ đọc). */
  async collect(today: string, c: ProgressAlertConfig): Promise<AlertRow[]> {
    const now = nowVN(), soon = dateToDb(addDays(today, 3)), from = dateToDb(today);
    const only = parseHvIds(c.chiHoSo).map((x) => parseInt(x, 36)).filter((n) => Number.isFinite(n) && n > 0);   // thử riêng một số hồ sơ
    const students = await this.prisma.student.findMany({ where: { status: { in: ACTIVE_FOR_TRAINING }, ...(c.chiHoSo.trim() ? { id: { in: only.length ? only : [0] } } : {}) }, orderBy: { id: 'asc' }, select: { id: true, fullName: true, profileCode: true, status: true, ownerId: true, classId: true, classJoinedAt: true, onlineHours: true, data: true, owner: { select: { fullName: true } } } });
    const classIds = [...new Set(students.map((s) => s.classId).filter((x): x is number => !!x))];
    const classEnd = new Map((classIds.length ? await this.prisma.class.findMany({ where: { id: { in: classIds } }, select: { id: true, endDate: true } }) : []).map((k) => [k.id, k.endDate ? dbToDate(k.endDate) : null]));
    const rows: AlertRow[] = [];
    // Chọn lịch theo tuần đang bật cho loại nào (và số lần mời tối đa) để báo học viên đã ngừng được mời vì không chọn
    const pcfg = normalizePracticeConfig(await this.settings.get(PRACTICE_CONFIG_KEY, null)), maxMoi = normalizeN8nRules(await this.settings.get('n8n_rules', null)).maxReminders;
    const tuanCats = ([['san_tho', 'sân thô', pcfg.tuanSanTho], ['duong_truong', 'DAT', pcfg.tuanDat], ['sa_hinh', 'sa hình', pcfg.tuanSaHinh]] as const).filter(([, , w]) => w.bat);
    const one = async (s: (typeof students)[number]): Promise<AlertRow | null> => {
      if (!studentCanBeReminded(s.status)) return null;
      const d = dataOf(s), th = d.theory as { mode?: string; startDate?: string; endDate?: string; endTime?: string } | undefined;
      // Lý thuyết mặc định KHÔNG điểm danh (học viên có thể không bấm xác nhận dù vẫn học), nên chỉ tính "vắng" khi giáo viên/văn phòng
      // đã GHI vắng cho buổi đó. Đếm liên tiếp từ buổi gần nhất; buổi không có điểm danh hoặc có mặt thì ngắt chuỗi.
      let vang = 0;
      if (th?.mode) {
        const plan = await this.theory.planOf(s.id).catch(() => null), past = (plan?.sessions ?? []).filter((x: any) => x.state === 'closed');
        const rec = past.length ? await this.prisma.attendance.findMany({ where: { studentId: s.id, sessionId: { in: past.map((x: any) => x.id) } }, select: { sessionId: true, attendanceStatus: true } }) : [];
        const st = new Map(rec.map((r) => [r.sessionId, r.attendanceStatus]));
        for (let i = past.length - 1; i >= 0 && st.get((past[i] as any).id) === 'vang'; i--) vang++;
      }
      const pr = await this.progress.forStudent(s.id), items = pr?.items ?? [];
      const needs = practiceNeeds(items), online = items.find((p) => p.row.loai === 'ly_thuyet_online');
      const mine = { OR: [{ studentId: s.id }, { participants: { some: { studentId: s.id, kind: { in: ['participant', 'guest', 'confirmed'] } } } }, ...(s.classId ? [{ classId: s.classId }] : [])] };
      const [last, upcoming, practiceUpcoming] = await Promise.all([
        this.prisma.session.findFirst({ where: { date: { lte: from }, OR: [{ attendance: { some: { studentId: s.id, attendanceStatus: 'co_mat' } } }, { participants: { some: { studentId: s.id, kind: 'confirmed' } } }, { type: 'Thực hành', category: 'san_tho', OR: [{ studentId: s.id }, { participants: { some: { studentId: s.id, kind: 'participant' } } }] }] }, orderBy: { date: 'desc' }, select: { date: true } }),
        this.prisma.session.count({ where: { date: { gte: from, lte: soon }, ...mine } }),
        this.prisma.session.count({ where: { type: 'Thực hành', date: { gte: from }, OR: [{ studentId: s.id }, { participants: { some: { studentId: s.id, kind: 'participant' } } }] } }),
      ]);
      // Mốc "chưa từng học": đang trong chuỗi lý thuyết (không điểm danh) thì chưa có dữ liệu để kết luận → không tính; xong lý thuyết thì tính từ ngày kết thúc lý thuyết;
      // học viên không có lịch lý thuyết thì tính từ ngày vào lớp.
      const theoryDone = theoryFinished(th, now), joined = s.classJoinedAt ? dbToDate(s.classJoinedAt) : null;
      const baseline = th?.mode ? (theoryDone && th.endDate && isDate(th.endDate) ? th.endDate : null) : (joined && joined <= today ? joined : null);
      const thieu = items.filter((p) => p.row.bat_buoc && p.tracked && !p.ok).map(remainText);
      const facts: AlertFacts = {
        vangLienTiep: vang, theoryStart: th?.startDate && isDate(th.startDate) ? th.startDate : null, theoryEnd: th?.endDate && isDate(th.endDate) ? th.endDate : null, theoryDone,
        hasNeeds: needs.length > 0, needsText: needs.map((n) => n.label).join(', '), practiceUpcoming,
        lastActive: last ? dbToDate(last.date) : null, baseline, upcomingSoon: upcoming > 0,
        onlineOpen: !!online && !online.ok, onlineNeed: online ? Number(online.row.so_luong) : 0, onlineHours: online ? Number(online.value) : 0,
        classEnd: s.classId ? classEnd.get(s.classId) ?? null : null, missing: thieu,
        tkChuaCo: (d.tkTreoGio as any)?.trang_thai === 'chua_co',
        khongChon: [],
      };
      for (const [cat, ten] of tuanCats) { const k = await inviteStreak(this.prisma, s.id, cat); if (k.streak >= maxMoi) facts.khongChon!.push({ ten, lan: k.streak }); }
      const issues = evaluateAlerts(facts, today, c);
      return issues.length ? { id: s.id, name: s.fullName, code: s.profileCode ?? '', ownerId: s.ownerId, ownerName: s.owner?.fullName ?? '', issues, thieu } : null;
    };
    for (let i = 0; i < students.length; i += 6) for (const r of await Promise.all(students.slice(i, i + 6).map((s) => one(s).catch((e) => { this.log.warn(`Bỏ qua học viên ${s.id}: ${e?.message ?? e}`); return null; })))) if (r) rows.push(r);
    return rows;
  }

  /** Xem trước (không gửi gì): danh sách học viên đang chậm tiến độ và ai đã được báo trong đợt hiện tại. */
  async preview(c: ProgressAlertConfig, today = nowVN().date) {
    const list = await this.collect(today, c), state = await this.state(), bucket = alertBucket(today, c.lapLaiDays);
    return { today, enabled: c.enabled, chiHoSo: c.chiHoSo, total: list.length, items: list.map((x) => ({ id: x.id, name: x.name, code: x.code, owner: x.ownerName, issues: x.issues.map((i) => i.staff), thieu: x.thieu, daBao: this.sent(state, x, bucket) })) };
  }

  private testSeq = 0;
  /**
   * Gửi thử: với MỖI hồ sơ trong "Chỉ áp cho hồ sơ" (tối đa 3) tạo ngay một tin "Nhắc tiến độ học" cho học viên và một tin gộp cho người phụ trách,
   * bỏ qua 5 tiêu chí (nội dung "(THỬ)…"; dòng "còn thiếu" lấy số liệu thật). Tin đi đúng các kênh như tin thật. KHÔNG ghi trạng thái chống báo trùng
   * của lần chạy thật; mỗi lần bấm một mã nguồn khác. Tôn trọng công tắc báo học viên / báo người phụ trách. Ô trống thì từ chối (không bao giờ gửi thử cho mọi học viên).
   */
  async sendTest(c: ProgressAlertConfig) {
    const ids = parseHvIds(c.chiHoSo).map((x) => parseInt(x, 36)).filter((n) => Number.isFinite(n) && n > 0);
    if (!c.chiHoSo.trim() || !ids.length) throw new BadRequestException('Cần điền và lưu "Chỉ áp cho hồ sơ" trước khi gửi thử (không gửi thử cho mọi học viên).');
    if (ids.length > 3) throw new BadRequestException('Gửi thử tối đa 3 hồ sơ mỗi lần. Hãy rút gọn "Chỉ áp cho hồ sơ".');
    const students = await this.prisma.student.findMany({ where: { id: { in: ids } }, orderBy: { id: 'asc' }, select: { id: true, fullName: true, profileCode: true, status: true, ownerId: true } });
    if (!students.length) throw new NotFoundException('Không tìm thấy hồ sơ nào trong "Chỉ áp cho hồ sơ".');
    const stamp = `${Date.now().toString(36)}${(++this.testSeq).toString(36)}`, thu: AlertIssue = { kind: 'thu', student: '(THỬ) kiểm tra luồng cảnh báo', staff: '(THỬ) kiểm tra luồng cảnh báo' };
    const ketQua: { hv_id: string; hoc_vien: string; nguoi_phu_trach: string }[] = [];
    for (const s of students) {
      const thieu = ((await this.progress.forStudent(s.id))?.items ?? []).filter((p) => p.row.bat_buoc && p.tracked && !p.ok).map(remainText);
      let hv = 'tắt (không báo học viên)', nv = 'tắt (không báo người phụ trách)';
      if (c.baoHocVien) hv = !studentCanBeReminded(s.status) ? `bỏ qua (trạng thái "${s.status}")` : (await this.notify.send('hoc_vien', s.id, 'schedule', PROGRESS_ALERT_TITLE, studentAlertText(s.fullName, [thu], thieu), `prog-test-hv-${s.id}-${stamp}`).catch(() => false)) ? 'đã tạo' : 'không tạo được';
      if (c.baoNhanVien) {
        const role = s.ownerId ? 'sap_lich' : 'admin', rid = s.ownerId ?? 0;
        nv = (await this.notify.send(role, rid, 'progress_alert', 'Học viên chậm tiến độ (1)', staffDigestText([{ name: s.fullName, code: s.profileCode ?? '', issues: [thu], thieu }]), `prog-test-nv-${role}-${rid}-${s.id}-${stamp}`).catch(() => false)) ? (s.ownerId ? 'đã tạo' : 'đã tạo (về quản trị)') : 'không tạo được';
      }
      ketQua.push({ hv_id: s.id.toString(36), hoc_vien: hv, nguoi_phu_trach: nv });
    }
    return { ok: true, hv_id: ketQua[0].hv_id, ma_nguon: `prog-test-${stamp}`, ket_qua: ketQua };
  }

  private async state(): Promise<Record<string, { sig: string; b: number }>> {
    const s = await this.settings.get<{ entries?: Record<string, { sig: string; b: number }> }>(STATE_KEY, null);
    return s && typeof s === 'object' && s.entries && typeof s.entries === 'object' ? s.entries : {};
  }
  private sent(state: Record<string, { sig: string; b: number }>, x: AlertRow, bucket: number) { const e = state[String(x.id)]; return !!e && e.sig === alertSignature(x.issues) && e.b === bucket; }

  /** Gửi cảnh báo hôm nay. Trả số thông báo mới (học viên + người phụ trách). Chạy lại không gửi trùng. */
  async run(today: string, c: ProgressAlertConfig): Promise<number> {
    if (!c.enabled || (!c.baoHocVien && !c.baoNhanVien)) return 0;
    const list = await this.collect(today, c), state = await this.state(), bucket = alertBucket(today, c.lapLaiDays);
    let n = 0;
    const fresh = list.filter((x) => !this.sent(state, x, bucket)), groups = new Map<string, AlertRow[]>();
    for (const x of fresh) {
      const sig = alertSignature(x.issues);
      if (c.baoHocVien && await this.notify.send('hoc_vien', x.id, 'schedule', PROGRESS_ALERT_TITLE, studentAlertText(x.name, x.issues, x.thieu), `prog-hv-${x.id}-${sig}-${bucket}`).catch(() => false)) n++;
      if (c.baoNhanVien) { const k = x.ownerId ? `sap_lich:${x.ownerId}` : 'admin:0'; groups.set(k, [...(groups.get(k) ?? []), x]); }
    }
    for (const [k, rows] of groups) {
      const [role, id] = k.split(':') as ['sap_lich' | 'admin', string];
      const title = `Học viên chậm tiến độ (${rows.length})`;
      if (await this.notify.send(role, Number(id), 'progress_alert', title, staffDigestText(rows.map((x) => ({ name: x.name, code: x.code, issues: x.issues, thieu: x.thieu }))), `prog-nv-${role}-${id}-${today}-${createHash('md5').update(rows.map((x) => x.id).join(',')).digest('hex').slice(0, 8)}`).catch(() => false)) n++;
    }
    // ghi nhớ đợt đã báo. Học viên hết chậm rồi chậm lại TRONG CÙNG ĐỢT thì không báo lại (tránh làm phiền); sang đợt mới hoặc đổi nhóm vấn đề thì báo.
    const next: Record<string, { sig: string; b: number }> = {};
    for (const [k, e] of Object.entries(state)) if (e && e.b === bucket) next[k] = e;
    for (const x of list) next[String(x.id)] = this.sent(state, x, bucket) ? state[String(x.id)] : { sig: alertSignature(x.issues), b: bucket };
    await this.settings.set(null, STATE_KEY, { entries: next });
    return n;
  }
}
