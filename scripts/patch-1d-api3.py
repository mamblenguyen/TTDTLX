# Thêm endpoint doc-form cho form thêm mới (chạy một lần).
import os
root = os.path.join(os.path.dirname(__file__), '..', 'apps', 'api', 'src', 'students')
p = os.path.join(root, 'students.controller.ts')
s = open(p, encoding='utf-8').read()
s = s.replace("  @Get(':id/form') @OfficeOnly()", "  @Get('doc-form') @OfficeOnly() docForm() { return this.d.newForm(); }\n  @Get(':id/form') @OfficeOnly()", 1)
open(p, 'w', encoding='utf-8').write(s)
p = os.path.join(root, 'student-docs.service.ts')
s = open(p, encoding='utf-8').read()
s = s.replace("  /** Giấy tờ nhóm \"hoc\"", "  /** Danh mục giấy tờ cho form thêm mới (chưa có hồ sơ). */\n  newForm() { return this.formList(this.prisma, 0, {}); }\n  /** Giấy tờ nhóm \"hoc\"", 1)
open(p, 'w', encoding='utf-8').write(s)
print('ok')
