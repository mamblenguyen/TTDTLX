# Vá lần 2 Bước 1c (chạy một lần): đóng lỗ hổng học viên đọc hồ sơ bạn cùng lớp + sửa nhãn trong test.
import os
base = os.path.join(os.path.dirname(__file__), '..', 'apps', 'api')
def rd(p): return open(os.path.join(base, p), encoding='utf-8').read()
def wr(p, s): open(os.path.join(base, p), 'w', encoding='utf-8').write(s)

s = rd('src/students/students.controller.ts')
s = s.replace("import { CurrentUser, OfficeOnly, StaffOnly } from '../auth/decorators';", "import { CurrentUser, OfficeOnly, StaffOnly } from '../auth/decorators';")
s = s.replace("  @Get(':id/detail') detail(", "  @Get(':id/detail') @StaffOnly() detail(").replace("  @Get(':id/print') print(", "  @Get(':id/print') @StaffOnly() print(")
wr('src/students/students.controller.ts', s)

s = rd('src/students/students.service.ts')
old = "    if (!(await this.scope.canSeeClass(u, s.classId)) && !(u.role === 'hoc_vien' && u.entityId === id)) throw new ForbiddenException('Học viên ngoài phạm vi quản lý.');"
new = "    // Học viên chỉ xem hồ sơ của chính mình (không xem bạn cùng lớp); nhân viên theo phạm vi lớp.\n    if (u.role === 'hoc_vien' ? u.entityId !== id : !(await this.scope.canSeeClass(u, s.classId))) throw new ForbiddenException('Học viên ngoài phạm vi quản lý.');"
assert old in s
wr('src/students/students.service.ts', s.replace(old, new))

t = rd('test/api.e2e-spec.ts')
t = t.replace("'Hồ sơ học chưa đủ theo quy định: Đã nộp: Đơn đề nghị học lái xe; Đã nộp: CCCD.'", "'Hồ sơ học chưa đủ theo quy định: Đã nộp: Đơn đề nghị học lái xe; Đã nộp: Bản photo CCCD.'")
t = t.replace("expect(has(r, 'Đã nộp: CCCD')).toBe(true);", "expect(has(r, 'Đã nộp: Bản photo CCCD')).toBe(true);")
t += """

describe('Học viên chỉ đọc được hồ sơ của chính mình', () => {
  it('không xem được bạn cùng lớp qua GET /students/:id, /detail, /print', async () => {
    const other = (await prisma.student.findFirstOrThrow({ where: { fullName: 'Học Viên B' } })).id; // cùng lớp B-01 với hv_a
    await student.get(`/api/students/${other}`).expect(403); await student.get(`/api/students/${other}/detail`).expect(403); await student.get(`/api/students/${other}/print`).expect(403);
    await student.get(`/api/students/${ids.studentA}`).expect(200); // hồ sơ của chính mình
  });
});
"""
wr('test/api.e2e-spec.ts', t)
print('ok')
