import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ScopeService } from '../common/scope.service';
import { AuditService } from '../common/audit.service';
import { ProgressService } from '../common/progress.service';
import { AuthUser, canAccess, isAdmin, isOffice, isScheduler } from '../auth/access';
import { LICENSE_CLASSES } from '../common/constants';
import { dateToDb, dbToDate, isDate, nowVN } from '../common/time';
import { hashPassword } from '../auth/auth.service';
import { isEmail, normalizePhone, sanitizeText, sanitizeTextarea, sanitizeUser, splitTuition, validateSchedule } from '../common/fee-schedule';
import { checklistComplete, paidAmount, studentChanges, studentChecklist, studentTransition, STUDENT_STATUS_LIST } from '../common/student-rules';
import { withNamedLock } from '../common/lock';
import { StudentsService } from './students.service';

/** Trường hồ sơ theo quy định lưu trong `data` (legal_student_fields của bản gốc). */
export const LEGAL_FIELDS = ['quoc_tich', 'cu_tru_loai', 'cu_tru_so', 'ho_chieu_so', 'don_ngay', 'anh_ngay_chup', 'tuoc_gplx', 'gplx_cu_so', 'gplx_cu_hang', 'gplx_cu_ngay_cap', 'gplx_cu_noi_cap', 'nam_lai_xe_an_toan', 'ban_khai_ngay', 'bang_thcs', 'xn_hoan_thanh_so', 'xn_hoan_thanh_ngay'];
const fail = (m: string): never => { throw new BadRequestException(m); };
const num = (v: unknown) => Number(v ?? 0) || 0;
const dataOf = (s: any): Record<string, any> => (s?.data && typeof s.data === 'object' && !Array.isArray(s.data) ? { ...(s.data as any) } : {});

@Injectable()
export class StudentFormService {
  constructor(private prisma: PrismaService, private scope: ScopeService, private audit: AuditService, private progress: ProgressService, private students: StudentsService) {}

  /** Mã chống gửi form hai lần khi tạo mới (operation_field / check_operation). */
  async operationToken(u: AuthUser) {
    const token = randomBytes(16).toString('hex');
    await this.prisma.businessToken.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 2 * 3600_000) } } });
    await this.prisma.businessToken.create({ data: { token, actionName: 'student-create', accountId: u.accountId } });
    return { token };
  }

  /** Giá trị hiện có của hồ sơ theo TÊN TRƯỜNG CỦA FORM GỐC (để vẽ lại form sửa). */
  async formValues(u: AuthUser, id: number) {
    const s = await this.prisma.student.findUnique({ where: { id } });
    if (!s || !(await this.scope.canSeeClass(u, s.classId))) throw new NotFoundException('Không tìm thấy học viên.');
    const d = dataOf(s);
    const acc = await this.prisma.account.findFirst({ where: { entityId: id, role: 'hoc_vien' } });
    const pay = await this.prisma.payment.aggregate({ where: { studentId: id }, _sum: { amount: true }, _count: { _all: true } });
    const v: Record<string, any> = {
      ho_ten: s.fullName, sdt: s.phone ?? '', ngay_sinh: dbToDate(s.dob), gioi_tinh: s.gender ?? '', cccd: s.cccd ?? '', cccd_ngay_cap: dbToDate(s.cccdIssuedAt), cccd_noi_cap: s.cccdIssuedPlace ?? '', dia_chi: s.address ?? '', email: s.email ?? '',
      hang_dang_ky: s.licenseClass ?? '', course_id: s.courseId ?? 0, lop_id: s.classId ?? 0, trang_thai: s.status, nguoi_phu_trach: s.ownerId ?? 0, hocphi_tong: Number(s.tuitionTotal), ma_ho_so: s.profileCode ?? '',
      emergency_name: s.emergencyName ?? '', emergency_phone: s.emergencyPhone ?? '', username: acc?.username ?? '', gplx_cu_hang: s.currentLicense ?? '',
      source: d.source ?? '', gks_so: d.gks_so ?? '', gks_co_so: d.gks_co_so ?? '', gks_ngay_cap: d.gks_ngay_cap ?? '', gks_han: d.gks_han ?? '', gplx_so: d.gplx_so ?? '', gplx_ngay_cap: d.gplx_ngay_cap ?? '',
      fee_schedule: Array.isArray(s.feeSchedule) ? s.feeSchedule : [], fee_deposit: d.fee_deposit ?? '', fee_deposit_date: d.fee_deposit_date ?? '',
    };
    for (const k of LEGAL_FIELDS) if (k !== 'gplx_cu_hang') v[k] = d[k] ?? '';
    const paid = paidAmount(d.openingPaid, Number(pay._sum.amount ?? 0), pay._count._all, d.paidLegacy);
    return { values: v, revision: this.students.revisionOf(s), paid, hasPassword: !!acc };
  }

  /** Lưu hồ sơ (thêm: id=null, sửa: id). Mọi kiểm tra theo đúng thứ tự và câu chữ của views/hoc-vien.php. */
  async save(u: AuthUser, id: number | null, b: Record<string, any>) {
    if (!isOffice(u)) throw new ForbiddenException('Không có quyền.');
    const today = nowVN().date;
    const name = sanitizeText(b.ho_ten);
    if (!name) fail('Vui lòng nhập Họ tên.');
    const result = await withNamedLock(this.prisma, 'student-save', async (tx) => {
      let before: any = null;
      if (id) {
        before = await tx.student.findUnique({ where: { id } });
        if (!before || !(await this.scope.canSeeClass(u, before.classId))) throw new NotFoundException('Không tìm thấy học viên hoặc bạn không có quyền thao tác hồ sơ này.');
        if (this.students.revisionOf(before) !== String(b.revision ?? '')) fail('Hồ sơ đã được người khác cập nhật. Vui lòng mở lại để đối chiếu trước khi lưu.');
      } else {
        const tok = String(b.operation_token ?? '');
        if (!/^[a-f0-9]{32}$/.test(tok) || (await tx.businessToken.deleteMany({ where: { token: tok } })).count === 0) fail('Biểu mẫu đã được xử lý hoặc hết hạn. Vui lòng mở lại trang.');
      }
      const bd = dataOf(before);
      const cccd = String(b.cccd ?? '').replace(/\s+/g, '');
      if (cccd !== '') {
        const dup = await tx.student.findFirst({ where: { cccd, ...(id ? { id: { not: id } } : {}) }, select: { id: true } });
        if (dup) fail('CCCD đã có hồ sơ học viên. Vui lòng tìm hồ sơ hiện có để tránh ghi trùng.');
        if (!/^[0-9]{12}$/.test(cccd)) fail('CCCD phải gồm 12 chữ số.');
      }
      for (const k of ['ngay_sinh', 'cccd_ngay_cap', 'gks_ngay_cap', 'gks_han']) { const v = String(b[k] ?? ''); if (v && !isDate(v)) fail('Ngày trong hồ sơ không hợp lệ.'); }
      if (b.gks_ngay_cap && b.gks_han && String(b.gks_ngay_cap) > String(b.gks_han)) fail('Hạn giấy khám sức khỏe phải sau ngày cấp.');
      if (b.ngay_sinh && String(b.ngay_sinh) >= today) fail('Ngày sinh không hợp lệ.');
      const phone = normalizePhone(b.sdt);
      if (phone === null) fail('Số điện thoại không hợp lệ.');
      const email = String(b.email ?? '').trim();
      if (email && !isEmail(email)) fail('Thư điện tử không hợp lệ.');
      if (b.cccd_ngay_cap && String(b.cccd_ngay_cap) > today) fail('Ngày cấp CCCD không được ở tương lai.');
      for (const k of ['don_ngay', 'anh_ngay_chup', 'gplx_cu_ngay_cap', 'ban_khai_ngay', 'xn_hoan_thanh_ngay']) { const v = String(b[k] ?? ''); if (v && (!isDate(v) || v > today)) fail('Ngày trong hồ sơ theo quy định không hợp lệ hoặc ở tương lai.'); }
      if (!['', 'Việt Nam', 'Nước ngoài'].includes(String(b.quoc_tich ?? '')) || !['', 'co', 'khong'].includes(String(b.tuoc_gplx ?? '')) || !['', 'co'].includes(String(b.bang_thcs ?? ''))) fail('Lựa chọn trong hồ sơ theo quy định không hợp lệ.');
      if (String(b.gplx_cu_hang ?? '') !== '' && !LICENSE_CLASSES.includes(String(b.gplx_cu_hang))) fail('Hạng GPLX đang có không hợp lệ.');
      // TODO(Bước 1c): docs[] – giấy tờ nộp trực tiếp / tải tệp.
      const years = b.nam_lai_xe_an_toan;
      if (years !== undefined && String(years) !== '' && (!Number.isFinite(Number(years)) || Number(years) < 0 || Number(years) > 80)) fail('Số năm lái xe an toàn không hợp lệ.');
      const code = sanitizeText(b.ma_ho_so);
      if (code && (await tx.student.findFirst({ where: { profileCode: code, ...(id ? { id: { not: id } } : {}) }, select: { id: true } }))) fail('Mã hồ sơ đã tồn tại.');

      const classId = Math.max(0, parseInt(String(b.lop_id ?? '0'), 10) || 0);
      const license = sanitizeText(b.hang_dang_ky);
      let cls: any = null;
      if (classId) {
        cls = await tx.class.findUnique({ where: { id: classId } });
        if (!cls || !(await this.scope.canSeeClass(u, classId))) fail('Lớp không hợp lệ hoặc ngoài phạm vi quản lý.');
        if (!license || license !== cls.licenseClass) fail('Hạng đăng ký không khớp hạng đào tạo của lớp.');
        const changed = classId !== (before?.classId ?? 0);
        if (changed && cls.status !== 'Đang mở') fail('Không thể xếp mới vào lớp đã kết thúc.');
        if (id && changed) { const msg = await this.futureSessionsMessage(tx, id, before.classId); if (msg) fail(msg); }
        if (cls.capacity > 0 && (await tx.student.count({ where: { classId, id: { not: id ?? 0 }, status: { notIn: ['Nghỉ', 'Lưu trữ'] } } })) >= cls.capacity) fail('Lớp đã đủ sĩ số.');
      } else if (!isOffice(u)) fail('Giáo viên phải chọn lớp thuộc phạm vi phụ trách.');

      const tuition = num(b.hocphi_tong);
      if (!Number.isFinite(tuition) || tuition < 0) fail('Tổng học phí không hợp lệ.');
      const paidNow = id ? await this.paidOf(tx, before) : 0;
      const oldTuition = Number(before?.tuitionTotal ?? 0);
      if (id && tuition !== oldTuition && tuition < paidNow) fail('Tổng học phí không được nhỏ hơn số đã thu. Cần đối soát khoản điều chỉnh trước.');
      const feeEditor = canAccess(u, 'hoc-phi') || (isScheduler(u) && !id);
      if (!feeEditor && tuition !== oldTuition) fail('Bạn không có quyền thay đổi học phí.');

      let dates: unknown = b.fee_dates, amounts: unknown = b.fee_amounts;
      const inst = b.fee_installments ?? 'existing';
      if (typeof inst === 'object') fail('Số đợt đóng không hợp lệ.');
      if (String(inst) === '0') { dates = []; amounts = []; }
      else if (String(inst) !== 'existing') {
        const depRaw = b.fee_deposit ?? '';
        if (String(depRaw).trim() !== '' && !/^[0-9]{1,13}$/.test(String(depRaw).trim())) fail('Số tiền đóng trước không hợp lệ.');
        const deposit = parseInt(String(depRaw).trim() || '0', 10) || 0;
        if (deposit > 0 && deposit >= tuition) fail('Số tiền đóng trước phải nhỏ hơn tổng học phí.');
        const split = splitTuition(tuition - deposit, inst);
        if (!split.ok) fail(split.error);
        const expected = (split as any).value.length + (deposit > 0 ? 1 : 0);
        if (!Array.isArray(dates) || dates.length !== expected) fail('Vui lòng nhập hạn đóng cho đủ số đợt đã chọn.');
        if (!Array.isArray(amounts) || amounts.length !== expected) fail('Vui lòng nhập số tiền cho đủ số đợt đã chọn.');
      }
      const sch = validateSchedule(Array.isArray(dates) ? dates : dates === undefined ? [] : dates, Array.isArray(amounts) ? amounts : amounts === undefined ? [] : amounts, tuition);
      if (!sch.ok) fail(sch.error);
      const schedule = (sch as any).value as { date: string; amount: number }[];
      // TODO(Bước 1c): extra_fees – khoản phí khác.
      const signed = id ? await tx.contract.findFirst({ where: { studentId: id, status: 'signed' }, select: { id: true } }) : null;
      const oldSchedule = Array.isArray(before?.feeSchedule) ? before.feeSchedule : [];
      const sameSchedule = JSON.stringify(schedule) === JSON.stringify(oldSchedule.map((r: any) => ({ date: r.date, amount: Number(r.amount) })));
      if (!feeEditor && !sameSchedule) fail('Bạn không có quyền thay đổi lịch đóng học phí.');
      if (signed && !sameSchedule) fail('Lịch đóng học phí thuộc hợp đồng đã ký; không được sửa trực tiếp.');
      if (signed && classId !== (before.classId ?? 0)) fail('Chuyển lớp sau khi ký hợp đồng cần đối soát chương trình và lập phụ lục trước.');
      if (signed && (tuition !== oldTuition || license !== (before.licenseClass ?? ''))) fail('Hồ sơ có hợp đồng đã ký. Không được sửa trực tiếp học phí hoặc hạng học.');

      const username = sanitizeUser(b.username), password = String(b.password ?? '');
      if (!username && password !== '') fail('Cần tên đăng nhập khi tạo hoặc đổi mật khẩu học viên.');
      let account: any = null;
      if (username) {
        if (await tx.account.findFirst({ where: { username, NOT: { entityId: id ?? 0, role: 'hoc_vien' } }, select: { id: true } })) fail('Tên đăng nhập đã tồn tại.');
        account = id ? await tx.account.findFirst({ where: { entityId: id, role: 'hoc_vien' } }) : null;
        if ((!account || password !== '') && password.length < 6) fail('Mật khẩu phải có ít nhất 6 ký tự.');
      }
      const status = sanitizeText(b.trang_thai ?? 'Mới tiếp nhận');
      if (!STUDENT_STATUS_LIST.includes(status)) fail('Trạng thái hồ sơ không hợp lệ.');
      const from = before?.status ?? '';
      if (!studentTransition(from, status)) fail('Chuyển trạng thái không đúng trình tự. Hãy tiếp nhận, duyệt hồ sơ rồi mới chuyển sang đang học.');
      const reason = sanitizeTextarea(b.change_reason);
      if (id && (from !== status || classId !== (before.classId ?? 0) || license !== (before.licenseClass ?? '')) && !reason) fail('Cần ghi lý do thay đổi trạng thái, lớp hoặc hạng đăng ký.');

      const photo = !!before?.photoFileId || !!bd.anh_the_private || !!(bd.nhan_truc_tiep?.['Ảnh 3×4'] && (!('verified' in bd.nhan_truc_tiep['Ảnh 3×4']) || bd.nhan_truc_tiep['Ảnh 3×4'].verified));
      const asInput = (o: { cccd: string; dob: string; phone: string; address: string; license: string; foreign: boolean; residence: string }) => ({ cccd: o.cccd, dob: o.dob, phone: o.phone, address: o.address, licenseClass: o.license, foreign: o.foreign, residenceNo: o.residence, hasPhoto: photo });
      const prev = asInput({ cccd: before?.cccd ?? '', dob: dbToDate(before?.dob), phone: before?.phone ?? '', address: before?.address ?? '', license: before?.licenseClass ?? '', foreign: bd.quoc_tich === 'Nước ngoài', residence: bd.cu_tru_so ?? '' });
      const proposed = asInput({ cccd, dob: String(b.ngay_sinh ?? ''), phone: phone || '', address: sanitizeText(b.dia_chi), license, foreign: b.quoc_tich === 'Nước ngoài', residence: sanitizeText(b.cu_tru_so) });
      const prevOk = checklistComplete(studentChecklist(prev, today)), propOk = checklistComplete(studentChecklist(proposed, today));
      if (from === status && ['Đã duyệt hồ sơ', 'Đang học', 'Chờ thi', 'Đã thi đạt', 'Đã cấp GPLX'].includes(status) && prevOk && !propOk) fail('Không được xóa thông tin bắt buộc của hồ sơ đã duyệt. Hãy chuyển sang chờ bổ sung và ghi lý do nếu cần rà soát lại.');
      if (['Đã duyệt hồ sơ', 'Đang học'].includes(status) && status !== from) {
        if (!isOffice(u)) fail('Chỉ quản trị viên hoặc Sắp lịch được duyệt hồ sơ.');
        // TODO(Bước 1c): biz_document_checklist (Kho hồ sơ số) và legal_intake_reasons (điều kiện theo quy định).
        if (!propOk) fail('Cần đủ CCCD (hoặc giấy tờ cư trú với người nước ngoài), ngày sinh, liên hệ, địa chỉ, hạng đăng ký và ảnh thẻ đã lưu trước khi duyệt. Hãy lưu hồ sơ tiếp nhận trước.');
        if (status === 'Đang học' && !classId) fail('Cần xếp lớp trước khi chuyển sang đang học.');
      }
      // TODO(Bước 1c): 'Chờ thi' cần eligibility() (tiến độ + điều kiện sát hạch).
      if (['Đã thi đạt', 'Đã cấp GPLX'].includes(status) && status !== from && !(await tx.examResult.findFirst({ where: { studentId: id ?? 0, overallResult: 'dat' }, select: { id: true } }))) fail('Chưa có kết quả sát hạch đạt.');
      if (status === 'Đã cấp GPLX' && (!b.gplx_so || !isDate(String(b.gplx_ngay_cap ?? '')))) fail('Cần số GPLX và ngày cấp để xác nhận đã cấp GPLX.');

      /* ---------- ghi ---------- */
      const data = bd;
      for (const k of ['gks_so', 'gks_ngay_cap', 'gks_co_so', 'gks_han', 'gplx_so', 'gplx_ngay_cap', 'source']) data[k] = sanitizeText(b[k]);
      for (const k of LEGAL_FIELDS) if (k in b && k !== 'gplx_cu_hang') data[k] = sanitizeText(b[k]);
      if (['Đã duyệt hồ sơ', 'Đang học'].includes(status) && status !== from) { data.duyet_boi = u.entityId; data.duyet_luc = new Date().toISOString(); }
      data.events = [...(Array.isArray(data.events) ? data.events : []), { at: new Date().toISOString(), actor: u.entityId, name, reason, changes: studentChanges(before ?? {}, { classId: classId || null, licenseClass: license, status }) }];
      data.studentRevision = (Number(data.studentRevision) || 0) + 1;
      let courseId = before?.courseId ?? null;
      const wanted = Math.max(0, parseInt(String(b.course_id ?? '0'), 10) || 0);
      const course = wanted ? await tx.course.findUnique({ where: { id: wanted } }) : null;
      if (course && course.licenseClass === license) courseId = course.id;
      else if (before?.courseId) { const old = await tx.course.findUnique({ where: { id: before.courseId } }); if (!old || old.licenseClass !== license) courseId = null; }
      let ownerId = before?.ownerId ?? null;
      if (!id && isScheduler(u)) ownerId = u.entityId;
      if (isAdmin(u) && b.nguoi_phu_trach !== undefined) { const o = parseInt(String(b.nguoi_phu_trach), 10) || 0; ownerId = o && (await tx.staff.count({ where: { id: o, role: 'sap_lich' } })) ? o : null; }
      const row: any = {
        fullName: name.slice(0, 255), cccd: cccd || null, gender: ['Nam', 'Nữ', 'Khác'].includes(String(b.gioi_tinh)) ? b.gioi_tinh : null,
        cccdIssuedAt: b.cccd_ngay_cap ? dateToDb(String(b.cccd_ngay_cap)) : null, cccdIssuedPlace: sanitizeText(b.cccd_noi_cap) || null, dob: b.ngay_sinh ? dateToDb(String(b.ngay_sinh)) : null,
        phone: phone || null, address: sanitizeText(b.dia_chi) || null, email: email || null, licenseClass: license || null, classId: classId || null, status,
        tuitionTotal: tuition, feeSchedule: schedule.length ? (schedule as any) : Prisma.DbNull, emergencyName: sanitizeText(b.emergency_name) || null, emergencyPhone: sanitizeText(b.emergency_phone) || null,
        currentLicense: sanitizeText(b.gplx_cu_hang) || null, courseId, ownerId, data,
      };
      if (!id) row.intakeDate = dateToDb(today);
      if (code) row.profileCode = code;
      if (status === 'Đang học' && from !== status && !(before?.curriculumSnapshot)) {
        const rows = await this.progress.curriculumFor({ curriculumSnapshot: null, courseId, currentLicense: row.currentLicense, classId: row.classId });
        if (rows.length) row.curriculumSnapshot = { rows, takenAt: new Date().toISOString(), courseId, by: u.entityId };
      }
      const saved = id ? await tx.student.update({ where: { id }, data: row }) : await tx.student.create({ data: row });
      if (!code && !saved.profileCode) await tx.student.update({ where: { id: saved.id }, data: { profileCode: 'HV-' + String(saved.id).padStart(6, '0') } });
      if (username && (account || password.length >= 6)) {
        const hash = password ? hashPassword(password) : account.passwordHash;
        if (account) await tx.account.update({ where: { id: account.id }, data: { username, passwordHash: hash } });
        else await tx.account.create({ data: { username, passwordHash: hash, role: 'hoc_vien', entityId: saved.id } });
      }
      return { id: saved.id };
    });
    await this.audit.log(u, id ? 'update' : 'create', 'hoc-vien', result.id, name);
    return { id: result.id, message: id ? 'Đã cập nhật học viên.' : 'Đã thêm học viên.' };
  }

  private async paidOf(db: any, s: any) {
    const a = await db.payment.aggregate({ where: { studentId: s.id }, _sum: { amount: true }, _count: { _all: true } });
    return paidAmount(dataOf(s).openingPaid, Number(a._sum.amount ?? 0), a._count._all, dataOf(s).paidLegacy);
  }

  /** student_future_sessions_message: buổi đã xếp riêng sắp tới (chưa điểm danh) trong lớp hiện tại. */
  private async futureSessionsMessage(db: any, studentId: number, classId: number | null): Promise<string> {
    if (!classId) return '';
    const rows = await db.session.findMany({ where: { classId, date: { gte: dateToDb(nowVN().date) }, participants: { some: { studentId, kind: 'participant' } }, attendance: { none: { studentId } } }, orderBy: { date: 'asc' }, select: { date: true } });
    if (!rows.length) return '';
    const ds = rows.slice(0, 4).map((r: any) => { const d = dbToDate(r.date); return `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`; });
    return `Học viên còn ${rows.length} buổi đã xếp riêng sắp tới (${ds.join(', ')}${rows.length > 4 ? '…' : ''}). Hãy hủy hoặc bỏ học viên khỏi các buổi này trước khi đổi lớp, bảo lưu hoặc cho nghỉ.`;
  }
}
