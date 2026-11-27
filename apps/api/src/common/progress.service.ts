import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CurriculumRow, applyTheory, metricsOf, overallPercent, progressOf, rowsForStudent } from './progress';
import { dbToDate, nowVN } from './time';
import { theoryFinished } from './theory';

@Injectable()
export class ProgressService {
  constructor(private prisma: PrismaService) {}

  /** Nội dung học áp dụng cho học viên: bản chốt lúc ghi danh (nếu có), ngược lại theo khóa học. */
  async curriculumFor(student: { curriculumSnapshot: any; courseId: number | null; currentLicense: string | null; classId: number | null }): Promise<CurriculumRow[]> {
    const snap = student.curriculumSnapshot as { rows?: CurriculumRow[] } | null;
    if (snap?.rows?.length) return snap.rows;
    let courseId = student.courseId;
    if (!courseId && student.classId) courseId = (await this.prisma.class.findUnique({ where: { id: student.classId }, select: { courseId: true } }))?.courseId ?? null;
    if (!courseId) return [];
    const c = await this.prisma.course.findUnique({ where: { id: courseId }, select: { curriculum: true } });
    return rowsForStudent((c?.curriculum as CurriculumRow[] | null) ?? [], student.currentLicense);
  }

  /** Tiến độ của 1 học viên (thực hành, mô phỏng… tính theo buổi đã điểm danh "có mặt"; lý thuyết theo lịch cố định thì theo chuỗi buổi, không theo điểm danh). */
  async forStudent(studentId: number) {
    const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { id: true, curriculumSnapshot: true, courseId: true, currentLicense: true, classId: true, onlineHours: true, data: true } });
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
    const metrics = metricsOf(counted.map((a) => ({
      type: a.session.type, category: a.session.category, content: a.session.content, date: dbToDate(a.session.date), start: a.session.startTime, end: a.session.endTime,
      hours: Number(a.hours), km: Number(a.distanceKm), vehicleKind: a.session.vehicle?.vehicleType, vehicleClass: a.session.vehicle?.licenseClass,
    })));
    applyTheory(metrics, rows, theoryFinished((st.data as any)?.theory, nowVN())); // xong chuỗi 6 buổi theo lịch → mặc định đủ lý thuyết
    const items = progressOf(rows, metrics, Number(st.onlineHours));
    return { rows, metrics, items, percent: overallPercent(items) };
  }
}
