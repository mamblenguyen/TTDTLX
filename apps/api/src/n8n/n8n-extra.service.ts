import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { createHash } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { ProgressService } from '../common/progress.service';
import { BookingService } from '../booking/booking.service';
import { SanThoPublicService } from '../booking/san-tho-public.service';
import { StudentFormService } from '../students/student-form.service';
import { EXAM_PARTS } from '../common/class-rules';
import { hangLabel, hvIdOf } from '../common/n8n-api';
import { addDays, dateToDb, dbToDate, isDate } from '../common/time';
import { INACTIVE_STATUSES } from '../common/constants';
import { N8nRules } from '../common/n8n-jobs';

const dataOf = (s: any): Record<string, any> => (s?.data && typeof s.data === 'object' && !Array.isArray(s.data) ? s.data : {});
const PART_LABEL = Object.fromEntries(EXAM_PARTS) as Record<string, string>;
/** Giấy tờ mang theo mặc định khi đi thi / nhận bằng nếu quản trị chưa nhập riêng. */
export const GIAY_TO_THI_MAC_DINH = ['CCCD bản gốc'];
export const GIAY_TO_BANG_MAC_DINH = ['CCCD bản gốc', 'Giấy hẹn hoặc biên nhận hồ sơ (nếu có)'];
const sha8 = (s: string) => createHash('md5').update(s).digest('hex').slice(0, 8);

/** Dữ liệu và việc bổ trợ cho API n8n: sa hình, cảm ứng, bổ sung hồ sơ, giấy khám, thi, nhận bằng, hồ sơ thử, nhắc qua ứng dụng. Chỉ đọc. */
@Injectable()
export class N8nExtraService {
  constructor(private prisma: PrismaService, private booking: BookingService, private sanTho: SanThoPublicService, private progress: ProgressService, private mref: ModuleRef) {}
  private form() { return this.mref.get(StudentFormService, { strict: false }); }

  /** Học viên đang đánh dấu "hồ sơ thử" (data.hoSoThu = true). */
  async thuIds(): Promise<Set<number>> {
    const rows = await this.prisma.student.findMany({ where: { data: { path: '$.hoSoThu', equals: true } }, select: { id: true } });
    return new Set(rows.map((r) => r.id));
  }

  /** Giấy tờ bắt buộc còn thiếu (tên đã bỏ tiền tố "Đã nộp: "). Rỗng = đủ. */
  async boSung(studentId: number): Promise<string[]> {
    const s = await this.prisma.student.findUnique({ where: { id: studentId } });
    if (!s) return [];
    const e = await this.form().eligibilityOf(s);
    return (e.legal ?? []).filter((x: any) => x.group === 'hoc' && !x.ok && !/^Đang\/đã bị tước/.test(String(x.label))).map((x: any) => String(x.label).replace(/^Đã nộp: /, ''));
  }

  /** Hạn giấy khám sức khỏe nếu đã hết hạn hoặc còn trong `docWarnDays` ngày; null nếu không. */
  khamHan(student: { data: unknown }, ngay: string, docWarnDays: number): string | null {
    const han = String(dataOf(student).gks_han ?? '');
    return isDate(han) && han <= addDays(ngay, docWarnDays) ? han : null;
  }

  /** Sa hình: trang đăng ký đang mở và còn thiếu bao nhiêu (cùng điều kiện với link sa hình). */
  async saHinh(studentId: number) {
    const l = await this.sanTho.linkForN8n(studentId, 'sa_hinh');
    return { open: l.state === 'open', daHoc: l.da_hoc, daXep: l.da_xep, can: l.can, url: l.url, han: l.han, cau: l.message };
  }

  /**
   * Cảm ứng sa hình: chương trình có mục cảm ứng chưa đủ giờ và học viên đã được vào học sa hình (trang sa hình không bị khóa). Link dùng chung trang sa hình (cảm ứng).
   */
  async camUng(studentId: number, items: { row: { loai: string; so_luong: number }; value: number; ok: boolean }[]) {
    const it = items.find((p) => p.row.loai === 'cam_ung');
    if (!it || it.ok) return null;
    const st = await this.booking.items(studentId), bk = st.items as Record<string, any>, sh = bk.sa_hinh;
    const base = { gioDaHoc: Math.round(it.value * 100) / 100, gioCan: Number(it.row.so_luong) };
    if (sh) { const l = await this.sanTho.linkForN8n(studentId, 'sa_hinh'); return { ...base, open: !st.error && sh.status !== 'locked', url: l.url, han: l.han }; }
    // Khóa không có sa hình (nâng hạng, bằng C…): cảm ứng do nhân viên xếp buổi mô phỏng. Mời khi học viên đã được học thực hành
    // (có mục thực hành không bị khóa, vd. DAT đã mở); không có trang tự đăng ký nên link trống, tin ghi "liên hệ trung tâm".
    const open = !st.error && Object.values(bk).some((x: any) => x && x.status !== 'locked');
    return { ...base, open, url: '', han: '' };
  }

  /** Học viên đã được `classReminder` gửi thông báo đẩy thành công cho các buổi này: Map<mã buổi, tập mã học viên>. */
  async daNhacQuaApp(sessionIds: number[]): Promise<Map<number, Set<number>>> {
    const out = new Map<number, Set<number>>();
    if (!sessionIds.length) return out;
    const rows = await this.prisma.notificationDelivery.findMany({ where: { recipientRole: 'hoc_vien', channel: 'push', status: 'sent', notificationType: 'reminder', OR: sessionIds.flatMap((id) => [{ sourceKey: { startsWith: `reminder-${id}-` } }, { sourceKey: { startsWith: `theory-reminder-${id}-` } }]) }, select: { sourceKey: true, recipientId: true } });
    for (const r of rows) {
      const m = /^(?:theory-)?reminder-(\d+)-[0-9a-f]{32}-hv-(\d+)$/.exec(String(r.sourceKey ?? ''));
      if (!m || Number(m[2]) !== r.recipientId) continue;
      const set = out.get(Number(m[1])) ?? new Set<number>(); set.add(r.recipientId); out.set(Number(m[1]), set);
    }
    return out;
  }

  /** Buổi thi (đợt sát hạch / thi tốt nghiệp) của một ngày, dạng dòng cho API buổi học. */
  async examRows(ngay: string) {
    const sessions = await this.prisma.examSession.findMany({ where: { examDate: dateToDb(ngay) }, orderBy: { id: 'asc' } });
    const out: { examId: number; studentId: number; gio: string; diaDiem: string; loaiThi: string; giayTo: string[] }[] = [];
    for (const e of sessions) {
      const d = dataOf(e), ids: number[] = Array.isArray(d.hoc_vien_ids) ? d.hoc_vien_ids : [];
      for (const studentId of ids) out.push({ examId: e.id, studentId, gio: /^\d{2}:\d{2}$/.test(String(d.gio ?? '')) ? String(d.gio) : '', diaDiem: String(d.diem_don || e.location || ''), loaiThi: d.loai_thi === 'tot_nghiep' ? 'tot_nghiep' : 'sat_hach', giayTo: Array.isArray(d.giay_to_mang_theo) && d.giay_to_mang_theo.length ? d.giay_to_mang_theo : GIAY_TO_THI_MAC_DINH });
    }
    return out;
  }

  /** Nhắc học viên "chờ bổ sung" / "đã duyệt hồ sơ" (chưa vào danh sách đang học): chỉ việc bo_sung_ho_so. */
  async boSungChuaHoc(ngay: string, rules: N8nRules, zaloBy: Map<number, string>) {
    const students = await this.prisma.student.findMany({ where: { status: { in: ['Chờ bổ sung', 'Đã duyệt hồ sơ'] } }, select: { id: true, fullName: true, phone: true, licenseClass: true, courseId: true, classId: true } });
    if (!students.length) return [];
    const ids = students.map((s) => s.id), hist = new Map<number, { count: number; lastOk: string }>();
    // zaloBy chỉ gồm học viên đang học: bổ sung Zalo ID (còn quan tâm OA) của các hồ sơ chưa vào học.
    zaloBy = new Map(zaloBy);
    for (const z of await this.prisma.zaloContact.findMany({ where: { studentId: { in: ids }, following: true }, orderBy: [{ lastInteractAt: { sort: 'asc', nulls: 'first' } }, { id: 'asc' }], select: { studentId: true, userId: true } })) zaloBy.set(z.studentId, z.userId);
    for (const j of await this.prisma.n8nJob.findMany({ where: { ok: true, kind: 'bo_sung_ho_so', studentId: { in: ids } }, select: { studentId: true, sentAt: true } })) {
      const d = new Date(j.sentAt.getTime() + 7 * 3600e3).toISOString().slice(0, 10), c = hist.get(j.studentId);
      hist.set(j.studentId, { count: (c?.count ?? 0) + 1, lastOk: c && c.lastOk > d ? c.lastOk : d });
    }
    const out: any[] = [];
    for (const s of students) {
      const h = hist.get(s.id);
      if (h && (h.count >= rules.maxReminders || Math.round((Date.parse(ngay) - Date.parse(h.lastOk)) / 86400000) < rules.remindEveryDays)) continue;
      const thieu = await this.boSung(s.id);
      if (!thieu.length) continue;
      const lan = (h?.count ?? 0) + 1;
      out.push({ ma_viec: `bo_sung_ho_so:${hvIdOf(s.id)}:${lan}`, loai: 'bo_sung_ho_so', doi_tuong: 'hoc_vien', hv_id: hvIdOf(s.id), ho_ten: s.fullName, sdt: s.phone ?? '', zalo_id: zaloBy.get(s.id) ?? '', hang: hangLabel(s.licenseClass, undefined), lan, du_lieu: { giay_to_thieu: thieu } });
    }
    return out;
  }

  /**
   * Việc báo tin về thi và bằng (gửi một lần, không nhắc lại): du_dieu_kien_thi, bao_lich_thi, ket_qua_thi, nhan_bang.
   * Học viên đã thi đạt vẫn nhận kết quả và báo bằng; chỉ loại học viên đã nghỉ, bảo lưu, lưu trữ.
   */
  async reportJobs(ngay: string, rules: N8nRules, bat: (k: string) => boolean, zaloBy: Map<number, string>) {
    const rows: any[] = [], want = (k: string) => bat(k);
    if (!want('du_dieu_kien_thi') && !want('bao_lich_thi') && !want('ket_qua_thi') && !want('nhan_bang')) return rows;
    const courses = new Map((await this.prisma.course.findMany({ select: { id: true, title: true } })).map((c) => [c.id, c.title]));
    const base = async (studentId: number, loai: string, code: string, du_lieu: Record<string, unknown>) => {
      const s = await this.prisma.student.findUnique({ where: { id: studentId }, select: { id: true, fullName: true, phone: true, status: true, licenseClass: true, courseId: true } });
      if (!s || INACTIVE_STATUSES.includes(s.status)) return null;
      const hv = hvIdOf(s.id);
      return { ma_viec: `${loai}:${hv}:${code}`, loai, doi_tuong: 'hoc_vien', hv_id: hv, ho_ten: s.fullName, sdt: s.phone ?? '', zalo_id: zaloBy.get(s.id) ?? '', hang: hangLabel(s.licenseClass, courses.get(s.courseId ?? 0)), lan: 1, du_lieu };
    };
    const sent = async (codes: string[]) => (codes.length ? new Set((await this.prisma.n8nJob.findMany({ where: { OR: [{ ok: true }, { channel: 'bo_qua' }], jobCode: { in: codes } }, select: { jobCode: true } })).map((j) => j.jobCode)) : new Set<string>());   // bo_qua của việc báo một lần = đã xử lý xong

    if (want('bao_lich_thi')) {
      const exams = await this.prisma.examSession.findMany({ where: { examDate: { gte: dateToDb(ngay) } }, orderBy: { id: 'asc' } }), cand: { sid: number; code: string; du: Record<string, unknown> }[] = [];
      for (const e of exams) {
        const d = dataOf(e), date = dbToDate(e.examDate as Date), gio = /^\d{2}:\d{2}$/.test(String(d.gio ?? '')) ? String(d.gio) : '', diemDon = String(d.diem_don ?? ''), loai = d.loai_thi === 'tot_nghiep' ? 'tot_nghiep' : 'sat_hach';
        const giayTo = Array.isArray(d.giay_to_mang_theo) && d.giay_to_mang_theo.length ? d.giay_to_mang_theo : GIAY_TO_THI_MAC_DINH, tag = `e${e.id}-${sha8([date, gio, e.location ?? '', diemDon].join('|'))}`;
        for (const sid of (Array.isArray(d.hoc_vien_ids) ? d.hoc_vien_ids : []) as number[]) cand.push({ sid, code: tag, du: { loai_thi: loai, ngay: date, gio, dia_diem: e.location ?? '', diem_don: diemDon, giay_to_mang_theo: giayTo } });
      }
      const done = await sent(cand.map((c) => `bao_lich_thi:${hvIdOf(c.sid)}:${c.code}`));
      for (const c of cand) { if (done.has(`bao_lich_thi:${hvIdOf(c.sid)}:${c.code}`)) continue; const r = await base(c.sid, 'bao_lich_thi', c.code, c.du); if (r) rows.push(r); }
    }
    if (want('ket_qua_thi')) {
      const since = new Date(Math.max(Date.now() - 3 * 86400e3, rules.batTu.ket_qua_thi ? Date.parse(rules.batTu.ket_qua_thi) : 0)), results = await this.prisma.examResult.findMany({ where: { updatedAt: { gte: since } }, orderBy: { id: 'asc' } });
      const sessions = new Map((await this.prisma.examSession.findMany({ where: { id: { in: [...new Set(results.map((r) => r.examSessionId))] } } })).map((e) => [e.id, e]));
      const done = await sent(results.map((r) => `ket_qua_thi:${hvIdOf(r.studentId)}:r${r.id}`));
      for (const r of results) {
        if (done.has(`ket_qua_thi:${hvIdOf(r.studentId)}:r${r.id}`)) continue;
        const m = dataOf(r), parts: string[] = Array.isArray(m.exam_parts) ? m.exam_parts : [], dat = r.overallResult === 'dat', ex = sessions.get(r.examSessionId);
        const rot = parts.filter((p) => m[p] !== 'dat').map((p) => `${PART_LABEL[p] ?? p}${m[p] === 'vang' ? ' (vắng)' : ''}`);
        const row = await base(r.studentId, 'ket_qua_thi', `r${r.id}`, { loai_thi: dataOf(ex).loai_thi === 'tot_nghiep' ? 'tot_nghiep' : 'sat_hach', lan_thi: r.attemptNo, ket_qua: dat ? 'dat' : 'khong_dat', noi_dung_rot: dat ? [] : rot, huong_dan_thi_lai: dat ? '' : 'Liên hệ trung tâm để đăng ký thi lại.' });
        if (row) rows.push(row);
      }
    }
    if (want('nhan_bang')) {
      const ve = await this.prisma.student.findMany({ where: { data: { path: '$.bang.ve', equals: true } }, select: { id: true, data: true } });
      const done = await sent(ve.map((s) => `nhan_bang:${hvIdOf(s.id)}:1`));
      const from = rules.batTu.nhan_bang ? Date.parse(rules.batTu.nhan_bang) : 0;
      for (const s of ve) {
        if (from && !(Date.parse(String(dataOf(s).bang?.at ?? '')) >= from)) continue;   // bằng đã báo về trước khi bật loại này: không gửi bù
        if (done.has(`nhan_bang:${hvIdOf(s.id)}:1`)) continue;
        const b = dataOf(s).bang ?? {}, row = await base(s.id, 'nhan_bang', '1', { ngay_nhan_tu: isDate(String(b.nhanTu ?? '')) ? String(b.nhanTu) : '', dia_diem: String(b.diaDiem ?? ''), giay_to_mang_theo: Array.isArray(b.giayTo) && b.giayTo.length ? b.giayTo : GIAY_TO_BANG_MAC_DINH });
        if (row) rows.push(row);
      }
    }
    if (want('du_dieu_kien_thi')) {
      const cand = await this.prisma.student.findMany({ where: { status: { in: ['Đang học', 'Chờ thi', 'Đã duyệt hồ sơ'] } }, select: { id: true } });
      const done = await sent(cand.map((s) => `du_dieu_kien_thi:${hvIdOf(s.id)}:1`));
      for (const c of cand) {
        if (done.has(`du_dieu_kien_thi:${hvIdOf(c.id)}:1`)) continue;
        const full = await this.prisma.student.findUnique({ where: { id: c.id } });
        if (!full || !(await this.form().examReadiness(full)).ready) continue;
        const row = await base(c.id, 'du_dieu_kien_thi', '1', { buoc_tiep_theo: 'Trung tâm sẽ xếp lịch thi và báo lại cho bạn.' });
        if (row) rows.push(row);
      }
    }
    return rows;
  }
}
