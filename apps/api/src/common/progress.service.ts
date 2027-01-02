import { Injectable, Optional } from '@nestjs/common';
import { SettingsService } from './settings.service';
import { PRACTICE_CONFIG_KEY, normalizePracticeConfig } from './practice';
import { PrismaService } from '../prisma/prisma.service';
import { CurriculumRow, applyTheory, metricsOf, overallPercent, progressOf, rowsForStudent } from './progress';
import { dateToDb, dbToDate, nowVN, toMinutes } from './time';
import { theoryFinished } from './theory';
import { daChuyenDat, duSanTho, mienSanTho } from './san-tho-dat';

@Injectable()
export class ProgressService {
  constructor(private prisma: PrismaService, @Optional() private settings?: SettingsService) {}
  /** Công tắc "Sân thô cần điểm danh" (Cài đặt → Quy tắc xếp lịch). */
  async sanThoCanDiemDanh(): Promise<boolean> { return this.settings ? normalizePracticeConfig(await this.settings.get(PRACTICE_CONFIG_KEY, null)).sanThoCanDiemDanh : false; }

  /** Nội dung học áp dụng cho học viên: bản chốt lúc ghi danh (nếu có), ngược lại theo khóa học. */
  async curriculumFor(student: { curriculumSnapshot: any; courseId: number | null; currentLicense: string | null; classId: number | null; licenseClass?: string | null }): Promise<CurriculumRow[]> {
    const snap = student.curriculumSnapshot as { rows?: CurriculumRow[] } | null;
    if (snap?.rows?.length) return snap.rows;
    let courseId = student.courseId;
    if (!courseId && student.classId) courseId = (await this.prisma.class.findUnique({ where: { id: student.classId }, select: { courseId: true } }))?.courseId ?? null;
    // Lớp là tùy chọn: học viên chưa chọn khóa và không có lớp thì lấy khóa học mới nhất đúng hạng đăng ký.
    if (!courseId && student.licenseClass) courseId = (await this.prisma.course.findFirst({ where: { licenseClass: student.licenseClass }, orderBy: { id: 'desc' }, select: { id: true } }))?.id ?? null;
    if (!courseId) return [];
    const c = await this.prisma.course.findUnique({ where: { id: courseId }, select: { curriculum: true } });
    return rowsForStudent((c?.curriculum as CurriculumRow[] | null) ?? [], student.currentLicense);
  }

  /** Tiến độ của 1 học viên (thực hành, mô phỏng… tính theo buổi đã điểm danh "có mặt"; lý thuyết theo lịch cố định thì theo chuỗi buổi, không theo điểm danh). */
  async forStudent(studentId: number) {
    const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { id: true, curriculumSnapshot: true, courseId: true, currentLicense: true, classId: true, licenseClass: true, onlineHours: true, data: true } });
    if (!st) return null;
    const rows = await this.curriculumFor(st);
    const att = await this.prisma.attendance.findMany({
      where: { studentId, attendanceStatus: 'co_mat' },
      include: { session: { include: { vehicle: { select: { vehicleType: true, licenseClass: true } } } } },
    });
    // Học viên có lịch lý thuyết cố định: tiến độ lý thuyết KHÔNG theo điểm danh (điểm danh buổi lý thuyết tùy ý, không ảnh hưởng);
    // chỉ tính khi xong chuỗi buổi theo lịch. Các hạng mục khác (sa hình, DAT…) vẫn theo điểm danh.
    const hasPlan = !!(st.data as any)?.theory;
    const counted = hasPlan ? att.filter((a) => a.session.type !== 'Lý thuyết') : att;
    const attended = counted.map((a) => ({
      type: a.session.type, category: a.session.category, content: a.session.content, date: dbToDate(a.session.date), start: a.session.startTime, end: a.session.endTime,
      hours: Number(a.hours), km: Number(a.distanceKm), nightHours: a.nightHours == null ? null : Number(a.nightHours), vehicleKind: a.session.vehicle?.vehicleType, vehicleClass: a.session.vehicle?.licenseClass,
    }));
    const metrics = metricsOf([...attended, ...(await this.sanThoDone(studentId))]);
    if (hasPlan) {   // lý thuyết theo lịch: buổi đã qua giờ kết thúc là đã học, không cần điểm danh, không cần học bù
      const q = await this.theoryPassed(studentId), c = (metrics.cats.ly_thuyet ??= { sessions: 0, hours: 0, km: 0, days: 0 });
      c.sessions = Math.max(c.sessions, q.count); c.days = Math.max(c.days, q.count); c.hours = Math.max(c.hours, q.hours);
    }
    applyTheory(metrics, rows, theoryFinished((st.data as any)?.theory, nowVN())); // xong chuỗi 6 buổi theo lịch → mặc định đủ lý thuyết
    const items = progressOf(rows, metrics, Number(st.onlineHours));
    /* Miễn sân thô, hoặc đã chuyển sang DAT khi chưa đủ 4 buổi: sân thô không còn bắt buộc (không chặn thi, không tự xếp, không nhắc) */
    const thieuSt = items.some((x) => x.row.loai === 'san_tho' && !duSanTho(x)), sanThoThoi = thieuSt && (mienSanTho(st.data) || (await daChuyenDat(this.prisma, studentId, st.data)));
    const ra = sanThoThoi ? items.map((x) => (x.row.loai === 'san_tho' ? { ...x, row: { ...x.row, bat_buoc: false } } : x)) : items;
    return { rows, metrics, items: ra, percent: overallPercent(ra), sanThoThoi };
  }

  /** Số buổi lý thuyết theo lịch (chung, không thuộc lớp) của học viên đã qua giờ kết thúc, và tổng số giờ. */
  async theoryPassed(studentId: number): Promise<{ count: number; hours: number }> {
    const now = nowVN(), seen = new Set<number>(); let count = 0, hours = 0;
    for (const p of await this.prisma.sessionParticipant.findMany({ where: { studentId, kind: { in: ['guest', 'confirmed'] }, session: { type: 'Lý thuyết', classId: null } }, select: { session: { select: { id: true, date: true, startTime: true, endTime: true, data: true } } } })) {
      const s = p.session; if (seen.has(s.id) || (s.data as any)?.theory !== true) continue; seen.add(s.id);
      const d = dbToDate(s.date); if (d < now.date || (d === now.date && toMinutes(s.endTime) <= now.minutes)) { count++; hours += Math.max(0, (toMinutes(s.endTime) - toMinutes(s.startTime)) / 60); }
    }
    return { count, hours: Math.round(hours * 100) / 100 };
  }

  /**
   * Công tắc "Sân thô cần điểm danh" TẮT (mặc định): sân thô KHÔNG cần giáo viên điểm danh: buổi đã xếp cho học viên và đã kết thúc thì tự tính là đã học (đủ thời lượng buổi).
   * Buổi đã có điểm danh của học viên này thì bỏ qua ở đây (điểm danh có mặt đã được tính, vắng thì không tính).
   */
  private async sanThoDone(studentId: number) {
    if (await this.sanThoCanDiemDanh()) return [];   // bật "cần điểm danh": chỉ tính buổi điểm danh có mặt (đã có trong att)
    const now = nowVN();
    const rows = await this.prisma.session.findMany({
      where: { type: 'Thực hành', category: 'san_tho', date: { lte: dateToDb(now.date) }, attendance: { none: { studentId } }, OR: [{ studentId }, { participants: { some: { studentId, kind: 'participant' } } }] },
      select: { type: true, category: true, content: true, date: true, startTime: true, endTime: true },
    });
    return rows.filter((s) => dbToDate(s.date) < now.date || (dbToDate(s.date) === now.date && toMinutes(s.endTime) <= now.minutes)).map((s) => ({
      type: s.type, category: s.category, content: s.content, date: dbToDate(s.date), start: s.startTime, end: s.endTime,
      hours: Math.max(0, (toMinutes(s.endTime) - toMinutes(s.startTime)) / 60), km: 0,
    }));
  }
}
