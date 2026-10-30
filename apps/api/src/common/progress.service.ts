import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CurriculumRow, metricsOf, overallPercent, progressOf, rowsForStudent } from './progress';
import { dbToDate } from './time';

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

  /** Tiến độ của 1 học viên (chỉ tính buổi đã điểm danh "có mặt"). */
  async forStudent(studentId: number) {
    const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { id: true, curriculumSnapshot: true, courseId: true, currentLicense: true, classId: true, onlineHours: true } });
    if (!st) return null;
    const rows = await this.curriculumFor(st);
    const att = await this.prisma.attendance.findMany({
      where: { studentId, attendanceStatus: 'co_mat' },
      include: { session: { include: { vehicle: { select: { vehicleType: true, licenseClass: true } } } } },
    });
    const metrics = metricsOf(att.map((a) => ({
      type: a.session.type, category: a.session.category, content: a.session.content, date: dbToDate(a.session.date), start: a.session.startTime, end: a.session.endTime,
      hours: Number(a.hours), km: Number(a.distanceKm), vehicleKind: a.session.vehicle?.vehicleType, vehicleClass: a.session.vehicle?.licenseClass,
    })));
    const items = progressOf(rows, metrics, Number(st.onlineHours));
    return { rows, metrics, items, percent: overallPercent(items) };
  }
}
