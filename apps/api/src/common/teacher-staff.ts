import { Prisma } from '@prisma/client';

/**
 * Nhân sự được xếp dạy: giáo viên, và nhân viên Sắp lịch được đánh dấu "có dạy" (có chọn Phân loại giáo viên) – ví dụ người xếp xe kiêm dạy lái.
 * Dùng trong where của staff: `where: { AND: [TEACHER_STAFF], workStatus: ... }`.
 */
export const TEACHER_STAFF: Prisma.StaffWhereInput = { OR: [{ role: 'giao_vien' }, { role: 'sap_lich', teacherType: { not: null } }] };
