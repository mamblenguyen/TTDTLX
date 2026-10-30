# Vá một lần cho Bước 1c (đã chạy xong; giữ lại để tham chiếu). Không dùng trong quy trình thường.
import os
root = os.path.join(os.path.dirname(__file__), '..', 'apps', 'api', 'src')
def rd(p): return open(os.path.join(root, p), encoding='utf-8').read()
def wr(p, s): open(os.path.join(root, p), 'w', encoding='utf-8').write(s)

s = rd('common/common.module.ts')
s = s.replace("import { ProgressService } from './progress.service';", "import { ProgressService } from './progress.service';\nimport { SettingsService } from './settings.service';")
s = s.replace("providers: [ScopeService, AuditService, NotifyService, ProgressService], exports: [ScopeService, AuditService, NotifyService, ProgressService]", "providers: [ScopeService, AuditService, NotifyService, ProgressService, SettingsService], exports: [ScopeService, AuditService, NotifyService, ProgressService, SettingsService]")
wr('common/common.module.ts', s)

s = rd('students/student-form.service.ts')
s = s.replace("import { StudentsService } from './students.service';", "import { StudentsService } from './students.service';\nimport { SettingsService } from '../common/settings.service';\nimport { Meta, docRequirements, documentList, intakeReasons, isNew as isNewMeta, studentItems, upgradeNeed } from '../common/legal-student';")
s = s.replace("private progress: ProgressService, private students: StudentsService) {}", "private progress: ProgressService, private students: StudentsService, private settings: SettingsService) {}")
s = s.replace("        // TODO(Bước 1c): biz_document_checklist (Kho hồ sơ số) và legal_intake_reasons (điều kiện theo quy định).\n", "        // TODO(Bước 1d): biz_document_checklist (Kho hồ sơ số).\n")
s = s.replace("        if (status === 'Đang học' && !classId) fail('Cần xếp lớp trước khi chuyển sang đang học.');",
"""        const meta = this.metaOf({ ...before, fullName: name, cccd, phone: phone || '', address: sanitizeText(b.dia_chi), licenseClass: license, dob: b.ngay_sinh ? dateToDb(String(b.ngay_sinh)) : null, cccdIssuedAt: b.cccd_ngay_cap ? dateToDb(String(b.cccd_ngay_cap)) : null, cccdIssuedPlace: sanitizeText(b.cccd_noi_cap), currentLicense: sanitizeText(b.gplx_cu_hang), data: { ...bd, gks_so: sanitizeText(b.gks_so), gks_han: sanitizeText(b.gks_han), ...Object.fromEntries(LEGAL_FIELDS.filter((k) => k in b && k !== 'gplx_cu_hang').map((k) => [k, sanitizeText(b[k])])) } });
        const reasons = intakeReasons(await this.itemsOf(tx, id ?? 0, meta, before?.createdAt ? before.createdAt.toISOString().slice(0, 10) : ''));
        if (reasons.length) fail('Hồ sơ học chưa đủ theo quy định: ' + reasons.join('; ') + '.');
        if (status === 'Đang học' && !classId) fail('Cần xếp lớp trước khi chuyển sang đang học.');""")
methods = open(os.path.join(root, 'students/detail-methods.txt'), encoding='utf-8').read()
s = s.replace("  private async paidOf(db: any, s: any) {", methods + "  private async paidOf(db: any, s: any) {", 1)
wr('students/student-form.service.ts', s)

s = rd('students/students.controller.ts')
s = s.replace("  @Post('save') @OfficeOnly()", "  @Get(':id/detail') detail(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.f.detail(u, id); }\n  @Get(':id/print') print(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.f.printData(u, id); }\n  @Post('save') @OfficeOnly()", 1)
wr('students/students.controller.ts', s)
os.remove(os.path.join(root, 'students/detail-methods.txt'))
print('ok')
