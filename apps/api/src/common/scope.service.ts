import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser, isOffice, isStudent } from '../auth/access';

/** Phạm vi dữ liệu: văn phòng thấy tất cả; giáo viên chỉ lớp mình phụ trách; học viên chỉ chính mình. */
@Injectable()
export class ScopeService {
  constructor(private prisma: PrismaService) {}

  /** null = không giới hạn. */
  async visibleClassIds(u: AuthUser): Promise<number[] | null> {
    if (isOffice(u)) return null;
    if (isStudent(u)) {
      const s = await this.prisma.student.findUnique({ where: { id: u.entityId }, select: { classId: true } });
      return s?.classId ? [s.classId] : [];
    }
    const rows = await this.prisma.class.findMany({
      where: { OR: [{ theoryTeacherId: u.entityId }, { practiceTeacherId: u.entityId }, { teachers: { some: { staffId: u.entityId } } }] }, select: { id: true },
    });
    return rows.map((r) => r.id);
  }
  async canSeeClass(u: AuthUser, classId: number | null | undefined) {
    const ids = await this.visibleClassIds(u);
    return ids === null || (!!classId && ids.includes(classId));
  }
}
