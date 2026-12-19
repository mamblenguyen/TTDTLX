import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser, isOffice } from '../auth/access';
import { EXAM_CANDIDATE_STATUSES } from '../common/exam-policy';
import { StudentFormService } from './student-form.service';
import { StudentsService } from './students.service';

/**
 * Điều kiện dự thi trên DANH SÁCH học viên, chỉ cho người quản lý (quản trị, sắp lịch): cột "đủ / chưa đủ" và bộ lọc.
 * Chỉ đọc: không gửi thông báo, không đổi trạng thái, không ảnh hưởng xếp lịch hay tin nhắn Zalo.
 */
@Injectable()
export class ExamReadinessService {
  constructor(private prisma: PrismaService, private form: StudentFormService, private students: StudentsService) {}

  private async readyOf(rows: any[]): Promise<Map<number, { ready: boolean; missing: number }>> {
    const out = new Map<number, { ready: boolean; missing: number }>();
    for (let i = 0; i < rows.length; i += 8) {
      await Promise.all(rows.slice(i, i + 8).map(async (s) => { const r = await this.form.examReadiness(s); out.set(s.id, { ready: r.ready, missing: r.missing }); }));
    }
    return out;
  }

  async list(u: AuthUser, q: any) {
    if (!isOffice(u)) return this.students.list(u, q);
    const dk = q?.dk === 'du' ? 'du' : q?.dk === 'chua' ? 'chua' : '';
    let only: number[] | undefined;
    if (dk) {   // lọc: tính cho mọi ứng viên khớp bộ lọc hiện có (học viên đang học, chờ thi, đã duyệt hồ sơ), rồi mới phân trang
      const rows = await this.prisma.student.findMany({ where: { AND: [await this.students.whereFor(u, q), { status: { in: EXAM_CANDIDATE_STATUSES } }] } });
      const map = await this.readyOf(rows);
      only = rows.filter((r) => map.get(r.id)?.ready === (dk === 'du')).map((r) => r.id);
    }
    const res = await this.students.list(u, q, only);
    const cand = res.items.filter((i: any) => EXAM_CANDIDATE_STATUSES.includes(i.status));
    const map = await this.readyOf(cand.length ? await this.prisma.student.findMany({ where: { id: { in: cand.map((i: any) => i.id) } } }) : []);
    return { ...res, items: res.items.map((i: any) => ({ ...i, exam: map.get(i.id) ?? null })) };
  }
}
