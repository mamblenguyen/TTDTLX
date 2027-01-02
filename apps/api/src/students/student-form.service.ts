import { emitHoSoMoi } from '../common/hook-bus';
import { LinkKhoaService } from '../common/link-khoa.service';
import { LMS_TITLE, cauLink } from '../common/link-khoa';
import { loiHoSo } from '../common/ho-so-loi';
import { buocHocVien } from '../common/buoc-hoc-vien';
import { firstInstallmentPaid } from '../common/n8n-api';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ScopeService } from '../common/scope.service';
import { AuditService } from '../common/audit.service';
import { ProgressService } from '../common/progress.service';
import { AuthUser, canAccess, isAdmin, isOffice, isScheduler, isStudent } from '../auth/access';
import { LICENSE_CLASSES } from '../common/constants';
import { addDays, dateToDb, dbToDate, isDate, nowVN } from '../common/time';
import { hashPassword } from '../auth/auth.service';
import { planFeeSchedule, allocationLabel, scheduleBalance, isEmail, normalizePhone, sanitizeText, sanitizeTextarea, sanitizeUser, splitTuition, validateSchedule } from '../common/fee-schedule';
import { cleanProvince } from '../common/pickup';
import { ruocCfg } from '../common/diem-den';
import { docTinhNoiO, noiOCua } from '../common/noi-o';
import { capNhatDiemDen } from '../sessions/diem-den.service';
import { checklistComplete, paidAmount, studentChanges, studentChecklist, studentTransition, STUDENT_STATUS_LIST } from '../common/student-rules';
import { dropExtraFeeError, extraFeeDescription, extraFeeStatus, reconcileExtraFee, validateExtraFees } from '../common/extra-fees';
import { curriculumChecks, curriculumLine, curriculumReasons, eligibility, parseOnlineHours, profileReady } from '../common/eligibility';
import { EXAM_POLICY_KEY, debtOf, examChecks, normalizeExamPolicy } from '../common/exam-policy';
import { identityChanged } from '../common/person';
import { withNamedLock } from '../common/lock';
import { BranchService } from '../common/branch.service';
import { PAY_METHODS, paymentAllocation, receiptCode } from '../common/payment';
import { StudentsService } from './students.service';
import { StudentDocsService } from './student-docs.service';
import { PrivateFilesService } from '../common/private-files.service';
import { SettingsService } from '../common/settings.service';
import { Meta, docRequirements, documentList, intakeReasons, isNew as isNewMeta, studentItems, upgradeNeed } from '../common/legal-student';
import { normChannel } from '../common/zalo-queue';
import { TheoryService } from '../sessions/theory.service';
import { isTheoryMode, lmsLines, theoryFinished, theoryLicenseOk } from '../common/theory';
import { SCHOOLS_KEY, normalizeSchools, schoolIdOf, schoolOf, treoGioLink } from '../common/schools';
import { truongCuaKhoa } from '../common/khoa-info';
import { NotifyService } from '../common/notify.service';
import { ZaloContactService } from '../common/zalo-contact.service';

/** Trường hồ sơ theo quy định lưu trong `data` (legal_student_fields của bản gốc). */
export const LEGAL_FIELDS = ['quoc_tich', 'cu_tru_loai', 'cu_tru_so', 'ho_chieu_so', 'don_ngay', 'anh_ngay_chup', 'tuoc_gplx', 'gplx_cu_so', 'gplx_cu_hang', 'gplx_cu_ngay_cap', 'gplx_cu_noi_cap', 'gplx_cu_truc_tiep', 'nam_lai_xe_an_toan', 'ban_khai_ngay', 'bang_thcs', 'xn_hoan_thanh_so', 'xn_hoan_thanh_ngay'];
const fail = (m: string): never => { throw new BadRequestException(m); };
const num = (v: unknown) => Number(v ?? 0) || 0;
/** Mật khẩu 8 ký tự: chữ thường + số, bỏ ký tự dễ nhầm (0 o 1 l i). */
const genPassword = () => { const set = 'abcdefghjkmnpqrstuvwxyz23456789'; const buf = randomBytes(8); return Array.from(buf, (x) => set[x % set.length]).join(''); };
const dataOf = (s: any): Record<string, any> => (s?.data && typeof s.data === 'object' && !Array.isArray(s.data) ? { ...(s.data as any) } : {});

/** Hồ sơ đã nhận nhưng chưa vào học. */
const CHUA_VAO_HOC = ['Mới tiếp nhận', 'Chờ bổ sung', 'Đã duyệt hồ sơ'];

@Injectable()
export class StudentFormService {
  constructor(private prisma: PrismaService, private scope: ScopeService, private audit: AuditService, private progress: ProgressService, private students: StudentsService, private settings: SettingsService, private docs: StudentDocsService, private pfiles: PrivateFilesService, private branches: BranchService, private theory: TheoryService, private notify: NotifyService, private zalo: ZaloContactService, private linkKhoa: LinkKhoaService) {}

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
    const theoKhoa = treoGioLink(normalizeSchools(await this.settings.get(SCHOOLS_KEY, null)), await truongCuaKhoa(this.prisma, s.classId), null, '');
    const v: Record<string, any> = {
      ho_ten: s.fullName, sdt: s.phone ?? '', ngay_sinh: dbToDate(s.dob), gioi_tinh: s.gender ?? '', cccd: s.cccd ?? '', cccd_ngay_cap: dbToDate(s.cccdIssuedAt), cccd_noi_cap: s.cccdIssuedPlace ?? '', dia_chi: s.address ?? '', tinh: s.province ?? '', email: s.email ?? '',
      tinh_noi_o: s.homeProvince ?? '', tinh_noi_o_goi_y: noiOCua(s, await ruocCfg(this.prisma)).goiY, vi_tri_don: s.pickupSpot ?? '',
      hang_dang_ky: s.licenseClass ?? '', course_id: s.courseId ?? 0, lop_id: s.classId ?? 0, trang_thai: s.status, nguoi_phu_trach: s.ownerId ?? 0, hocphi_tong: Number(s.tuitionTotal), chi_nhanh: s.branchId || (await this.branches.defaultId()), ghi_chu: s.note ?? '', ma_ho_so: s.profileCode ?? '',
      emergency_name: s.emergencyName ?? '', emergency_phone: s.emergencyPhone ?? '', username: acc?.username ?? '', gplx_cu_hang: s.currentLicense ?? '', kenh_nhan_tin: s.contactChannel || 'auto', ho_so_du: d.ho_so_du ? '1' : '', ly_thuyet_mode: d.theory?.mode ?? d.theoryChoice?.mode ?? '',
      ruoc: d.ruoc === 'khong' ? 'khong' : 'co', truong_id: schoolIdOf(d) ? String(schoolIdOf(d)) : '', truong_khoa: theoKhoa.school?.name ?? '',
      source: d.source ?? '', gks_so: d.gks_so ?? '', gks_co_so: d.gks_co_so ?? '', gks_ngay_cap: d.gks_ngay_cap ?? '', gks_han: d.gks_han ?? '', gplx_so: d.gplx_so ?? '', gplx_ngay_cap: d.gplx_ngay_cap ?? '',
      extra_fees: Array.isArray(d.extra_fees) ? d.extra_fees : [], fee_schedule: Array.isArray(s.feeSchedule) ? s.feeSchedule : [], fee_deposit: d.fee_deposit ?? '', fee_deposit_date: d.fee_deposit_date ?? '',
    };
    for (const k of LEGAL_FIELDS) if (k !== 'gplx_cu_hang') v[k] = d[k] ?? '';
    const paid = paidAmount(d.openingPaid, Number(pay._sum.amount ?? 0), pay._count._all, d.paidLegacy);
    const m = this.metaOf(s);
    return { values: v, revision: this.students.revisionOf(s), paid, hasPassword: !!acc, docForm: await this.docs.formList(this.prisma, id, m) };
  }

  /** Lưu hồ sơ (thêm: id=null, sửa: id). Mọi kiểm tra theo đúng thứ tự và câu chữ của views/hoc-vien.php. */
  async save(u: AuthUser, id: number | null, b: Record<string, any>, files: Express.Multer.File[] = [], opt: { /** Nhập hàng loạt: chưa có tỉnh nơi ở vẫn tạo, hồ sơ vào trang "chưa xác nhận". */ choXacNhanTinh?: boolean } = {}) {
    if (!isOffice(u)) throw new ForbiddenException('Không có quyền.');
    const created: string[] = [];
    const today = nowVN().date;
    const schools = normalizeSchools(await this.settings.get(SCHOOLS_KEY, null));
    const name = sanitizeText(b.ho_ten);
    if (String(b.loi_tung_o ?? '') === '1') {   // biểu mẫu trên web: báo lỗi của mọi ô một lần, ngay dưới từng ô
      const loi = loiHoSo(b, today, !id);
      if (!loi.cccd && b.cccd) { const t = await this.kiemTrung(u, { cccd: b.cccd, bo: id }); if (t.cccd.length && !id) loi.cccd = 'CCCD này đã có hồ sơ. Mở hồ sơ cũ, không tạo thêm.'; }
      if (Object.keys(loi).length) throw new BadRequestException({ message: `Chưa lưu. Có ${Object.keys(loi).length} ô cần sửa.`, loi });
    }
    if (!name) fail('Vui lòng nhập Họ tên.');
    let docWarn = '', doiNoiO = false;   // cảnh báo thiếu hồ sơ khi chuyển Chờ thi (không chặn)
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
      const tinhNoiO = b.tinh_noi_o === undefined ? '' : docTinhNoiO(b.tinh_noi_o, await ruocCfg(tx), before?.homeProvince);
      if (tinhNoiO === null || (!id && !tinhNoiO && !opt.choXacNhanTinh)) fail('Chọn tỉnh nơi ở của học viên');
      const viTri = b.vi_tri_don === undefined ? String(before?.pickupSpot ?? '') : sanitizeText(b.vi_tri_don).slice(0, 500), viTriDoi = viTri !== String(before?.pickupSpot ?? '');
      // Ô tick "đã nhận trực tiếp": trình duyệt không gửi ô bỏ tick, nên biểu mẫu gửi kèm cờ để biết cần xóa dấu cũ.
      if (b.gplx_cu_truc_tiep_f !== undefined) b.gplx_cu_truc_tiep = b.gplx_cu_truc_tiep ? '1' : '';
      if (before && Number(bd.person_id) > 0) { // thông tin cá nhân dùng chung nhiều lần ghi danh phải sửa ở module Ghi danh
        const siblings = (await tx.student.findMany({ where: { id: { not: id! } }, select: { id: true, data: true } })).filter((x: any) => Number(dataOf(x).person_id) === Number(bd.person_id));
        const cur = { cccd: before.cccd, gioi_tinh: before.gender, ngay_sinh: dbToDate(before.dob), cccd_ngay_cap: dbToDate(before.cccdIssuedAt), cccd_noi_cap: before.cccdIssuedPlace, sdt: before.phone, email: before.email, dia_chi: before.address, emergency_name: before.emergencyName, emergency_phone: before.emergencyPhone } as Record<string, string>;
        if (siblings.length && identityChanged(name, { name: before.fullName, values: cur }, { ...b, sdt: b.sdt === undefined ? undefined : normalizePhone(b.sdt) ?? b.sdt })) fail('Thông tin cá nhân dùng chung nhiều lần ghi danh. Hãy cập nhật tại Ghi danh / hồ sơ cá nhân để đồng bộ.');
      }
      const cccd = String(b.cccd ?? '').replace(/\s+/g, '');
      if (cccd !== '') {
        const pid = Number(bd.person_id) || 0; // cùng một người ghi danh thêm khóa thì được dùng chung CCCD
        const dups = await tx.student.findMany({ where: { cccd, ...(id ? { id: { not: id } } : {}) }, select: { id: true, data: true } });
        if (dups.some((x: any) => !pid || Number(dataOf(x).person_id) !== pid)) fail('CCCD đã có hồ sơ học viên. Vui lòng tìm hồ sơ hiện có để tránh ghi trùng.');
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
      if (b.docs !== undefined && b.docs !== null && typeof b.docs !== 'object') fail('Danh sách giấy tờ không hợp lệ.');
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
      const depRaw = String(b.fee_deposit ?? '').trim();
      if (depRaw !== '' && !/^[0-9]{1,13}$/.test(depRaw)) fail('Số tiền đóng trước không hợp lệ.');
      let deposit = 0;
      if (String(inst) !== 'existing') {
        const plan = planFeeSchedule(tuition, b.fee_deposit, inst);
        if (!plan.ok) fail(plan.error);
        const pl = (plan as any).value as { deposit: number; parts: number[]; singleLump: boolean };
        deposit = pl.deposit;
        const expected = pl.parts.length + (deposit > 0 ? 1 : 0);
        if (expected === 0) { dates = []; amounts = []; }
        else {
          if (!Array.isArray(dates) || dates.length !== expected) fail('Vui lòng nhập hạn đóng cho đủ số đợt đã chọn.');
          if (!Array.isArray(amounts) || amounts.length !== expected) fail('Vui lòng nhập số tiền cho đủ số đợt đã chọn.');
          if (deposit > 0 && (!isDate(String((dates as any[])[0] ?? '')) || Number((amounts as any[])[0]) !== deposit)) fail('Dòng đóng trước cần có ngày đóng trước hợp lệ và đúng số tiền đóng trước.');
        }
      } else if (!id && depRaw !== '' && Number(depRaw) > tuition) fail('Số tiền đóng trước không được lớn hơn tổng học phí.');
      // Đóng trước > 0 khi TẠO hồ sơ, ngày đóng trước ≤ hôm nay: tự lập phiếu thu. Sửa hồ sơ cũ không tự lập phiếu (tránh ghi trùng tiền).
      const depositDate = String(b.fee_deposit_date ?? '');
      let autoReceipt = 0;
      if (!id && String(inst) !== 'existing' && deposit > 0) {
        if (!isDate(depositDate)) fail('Ngày đóng trước không hợp lệ.');
        autoReceipt = depositDate <= today ? deposit : 0;
      }
      const depositMethod = String(b.fee_deposit_method ?? '') || 'Tiền mặt';
      if (autoReceipt && !PAY_METHODS.includes(depositMethod)) fail('Hình thức thu không hợp lệ.');
      const sch = validateSchedule(Array.isArray(dates) ? dates : dates === undefined ? [] : dates, Array.isArray(amounts) ? amounts : amounts === undefined ? [] : amounts, tuition);
      if (!sch.ok) fail(sch.error);
      const schedule = (sch as any).value as { date: string; amount: number }[];
      const oldFees: any[] = Array.isArray(bd.extra_fees) ? bd.extra_fees : [];
      const fees = validateExtraFees(b.extra_fees, oldFees);
      if (!fees.ok) fail(fees.error);
      if (!feeEditor && JSON.stringify((fees as any).value) !== JSON.stringify(oldFees.map((o) => ({ id: Number(o.id), type: o.type, amount: Number(o.amount), due_date: o.due_date, note: o.note ?? '' })))) fail('Bạn không có quyền thay đổi khoản phí khác.');
      const signed = id ? await tx.contract.findFirst({ where: { studentId: id, status: 'signed' }, select: { id: true } }) : null;
      const oldSchedule = Array.isArray(before?.feeSchedule) ? before.feeSchedule : [];
      const sameSchedule = JSON.stringify(schedule) === JSON.stringify(oldSchedule.map((r: any) => ({ date: r.date, amount: Number(r.amount) })));
      if (!feeEditor && !sameSchedule) fail('Bạn không có quyền thay đổi lịch đóng học phí.');
      if (signed && !sameSchedule) fail('Lịch đóng học phí thuộc hợp đồng đã ký; không được sửa trực tiếp.');
      if (signed && classId !== (before.classId ?? 0)) fail('Chuyển lớp sau khi ký hợp đồng cần đối soát chương trình và lập phụ lục trước.');
      if (signed && (tuition !== oldTuition || license !== (before.licenseClass ?? ''))) fail('Hồ sơ có hợp đồng đã ký. Không được sửa trực tiếp học phí hoặc hạng học.');

      const quick = String(b.quick ?? '') === '1';   // biểu mẫu thêm học viên gọn: tự tạo tài khoản, tự vào học khi đủ SĐT và hạng
      let username = sanitizeUser(b.username);
      // Thêm học viên mới mà không nhập tài khoản: tự tạo tài khoản theo số điện thoại (mật khẩu tự sinh, hiện một lần sau khi lưu); trùng tên đăng nhập thì bỏ qua, không chặn việc thêm hồ sơ.
      if (!id && quick && b.username === undefined && phone) { const cand = sanitizeUser(String(phone).replace(/\D+/g, '')); if (cand && !(await tx.account.findFirst({ where: { username: cand }, select: { id: true } }))) username = cand; }
      let password = String(b.password ?? '');
      let generatedPassword = '';
      if (!username && password !== '') fail('Cần tên đăng nhập khi tạo hoặc đổi mật khẩu học viên.');
      let account: any = null;
      if (username) {
        if (await tx.account.findFirst({ where: { username, NOT: { entityId: id ?? 0, role: 'hoc_vien' } }, select: { id: true } })) fail('Tên đăng nhập đã tồn tại.');
        account = id ? await tx.account.findFirst({ where: { entityId: id, role: 'hoc_vien' } }) : null;
        // Có tên đăng nhập mà bỏ trống mật khẩu khi tạo tài khoản mới → tự sinh mật khẩu 8 ký tự (chỉ hiện một lần).
        if (!account && password === '') { generatedPassword = genPassword(); password = generatedPassword; }
        if ((!account || password !== '') && password.length < 6) fail('Mật khẩu phải có ít nhất 6 ký tự.');
      }
      // Thêm mới mà không chọn trạng thái: đủ số điện thoại và hạng thì cho vào học luôn (Sắp lịch/quản trị), không thì để Mới tiếp nhận.
      const status = sanitizeText(b.trang_thai ?? (!id && quick && isOffice(u) && phone && license ? 'Đang học' : 'Mới tiếp nhận'));
      if (!STUDENT_STATUS_LIST.includes(status)) fail('Trạng thái hồ sơ không hợp lệ.');
      const from = before?.status ?? '';
      if (!studentTransition(from, status)) fail('Chuyển trạng thái không đúng trình tự. Hãy tiếp nhận, duyệt hồ sơ rồi mới chuyển sang đang học.');
      const reason = sanitizeTextarea(b.change_reason);   // không bắt buộc: nhật ký vẫn ghi người đổi và thời điểm
      // Ô tick "Hồ sơ đã đủ": thay cho việc kiểm từng giấy tờ. Biểu mẫu gửi kèm cờ để biết ô bỏ tick; gọi không kèm cờ thì giữ giá trị cũ.
      const docsOk = b.ho_so_du_f !== undefined ? !!b.ho_so_du && String(b.ho_so_du) !== '0' : (!id && quick && b.trang_thai === undefined && status === 'Đang học') || !!bd.ho_so_du;   // thêm mới tự vào học: coi như hồ sơ đã đủ (giấy tờ chỉ cảnh báo)

      const photo = !!before?.photoFileId || !!bd.anh_the_private || !!(bd.nhan_truc_tiep?.['Ảnh 3×4'] && (!('verified' in bd.nhan_truc_tiep['Ảnh 3×4']) || bd.nhan_truc_tiep['Ảnh 3×4'].verified));
      const asInput = (o: { cccd: string; dob: string; phone: string; address: string; license: string; foreign: boolean; residence: string }) => ({ cccd: o.cccd, dob: o.dob, phone: o.phone, address: o.address, licenseClass: o.license, foreign: o.foreign, residenceNo: o.residence, hasPhoto: photo });
      const prev = asInput({ cccd: before?.cccd ?? '', dob: dbToDate(before?.dob), phone: before?.phone ?? '', address: before?.address ?? '', license: before?.licenseClass ?? '', foreign: bd.quoc_tich === 'Nước ngoài', residence: bd.cu_tru_so ?? '' });
      const proposed = asInput({ cccd, dob: String(b.ngay_sinh ?? ''), phone: phone || '', address: sanitizeText(b.dia_chi), license, foreign: b.quoc_tich === 'Nước ngoài', residence: sanitizeText(b.cu_tru_so) });
      void prev; void proposed;   // CCCD, ngày sinh, địa chỉ, ảnh… không còn bắt buộc; chỉ cảnh báo ở bước Chờ thi
      if (['Đã duyệt hồ sơ', 'Đang học'].includes(status) && status !== from) {
        if (!isOffice(u)) fail('Chỉ quản trị viên hoặc Sắp lịch được duyệt hồ sơ.');
        if (!docsOk) fail('Hãy tick "Hồ sơ đã đủ" để xác nhận trước khi duyệt hoặc cho vào học.');
        if (!phone) fail('Cần số điện thoại học viên (dùng để báo lịch học).');
        if (!license) fail('Cần chọn hạng đăng ký học.');
        // Không bắt buộc xếp lớp để vào học; xếp lớp sau (cần để xếp lịch thực hành).
      }
      if (status === 'Chờ thi' && status !== from && id) {
        const meta = this.metaOf({ ...before, fullName: name, cccd, phone: phone || '', address: sanitizeText(b.dia_chi), licenseClass: license, dob: b.ngay_sinh ? dateToDb(String(b.ngay_sinh)) : null, cccdIssuedAt: b.cccd_ngay_cap ? dateToDb(String(b.cccd_ngay_cap)) : null, cccdIssuedPlace: sanitizeText(b.cccd_noi_cap), currentLicense: sanitizeText(b.gplx_cu_hang), data: { ...bd, gks_so: sanitizeText(b.gks_so), gks_han: sanitizeText(b.gks_han), ...Object.fromEntries(LEGAL_FIELDS.filter((k) => k in b && k !== 'gplx_cu_hang').map((k) => [k, sanitizeText(b[k])])) } });
        const items = await this.itemsOf(tx, id, meta, before?.createdAt ? before.createdAt.toISOString().slice(0, 10) : '');
        const prog = await this.progress.forStudent(id);
        const rows = await this.progress.curriculumFor({ curriculumSnapshot: before.curriculumSnapshot, courseId: before.courseId, currentLicense: sanitizeText(b.gplx_cu_hang) || null, classId: classId || null });
        const elig = eligibility({
          classId, status, legalBlocking: [],   // giấy tờ chỉ cảnh báo, không chặn
          profileOk: true,
          curriculum: curriculumReasons(prog?.items ?? [], rows.length > 0),
        });
        if (!elig.ready) fail(elig.reasons.join('; '));
        const tick = await this.submittedMap(tx, id ?? 0, meta, ['CCCD', 'Giấy tờ cư trú (người nước ngoài)', 'Giấy khám sức khỏe']);
        const missing = [...items.filter((x) => x.blocking).map((x) => x.label), ...(profileReady({ foreign: meta.quoc_tich === 'Nước ngoài', cu_tru_so: meta.cu_tru_so, cccd, hasPhoto: photo, gks_so: String(meta.gks_so ?? ''), gks_han: String(meta.gks_han ?? ''), identityTick: !!(meta.quoc_tich === 'Nước ngoài' ? tick['Giấy tờ cư trú (người nước ngoài)'] : tick['CCCD']), gksTick: !!tick['Giấy khám sức khỏe'], docsComplete: meta.giay_to_du?.on === true }, isDate, today) ? [] : ['Thiếu giấy tờ hoặc giấy khám sức khỏe thiếu hạn/hết hạn'])];
        if (missing.length) docWarn = ' Lưu ý hồ sơ còn thiếu: ' + [...new Set(missing)].join('; ') + '.';
      }
      if (['Đã thi đạt', 'Đã cấp GPLX'].includes(status) && status !== from && !(await tx.examResult.findFirst({ where: { studentId: id ?? 0, overallResult: 'dat' }, select: { id: true } }))) fail('Chưa có kết quả sát hạch đạt.');
      if (status === 'Đã cấp GPLX' && (!b.gplx_so || !isDate(String(b.gplx_ngay_cap ?? '')))) fail('Cần số GPLX và ngày cấp để xác nhận đã cấp GPLX.');

      /* ---------- ghi ---------- */
      const data = bd;
      data.ho_so_du = docsOk;
      for (const k of ['gks_so', 'gks_ngay_cap', 'gks_co_so', 'gks_han', 'gplx_so', 'gplx_ngay_cap', 'source']) data[k] = sanitizeText(b[k]);
      if (b.ruoc !== undefined) { if (b.ruoc === 'khong') data.ruoc = 'khong'; else delete data.ruoc; }   // Không rước = học viên tự đi (mặc định có rước theo nơi đăng ký)
      // Trường đào tạo (quyết định link học online 120 giờ gửi cho học viên): chỉ nhận mã trường đang có trong Cài đặt → Trường đào tạo.
      const schoolBefore = schoolOf(schools, data)?.name ?? '';
      if (b.truong_id !== undefined) { const sid = Math.trunc(Number(b.truong_id)) || 0; if (sid && !schools.some((x) => x.id === sid)) fail('Trường đào tạo không hợp lệ. Hãy tải lại trang.'); if (sid) data.truong_id = sid; else delete data.truong_id; }
      const schoolAfter = schoolOf(schools, data)?.name ?? '';
      for (const k of LEGAL_FIELDS) if (k in b && k !== 'gplx_cu_hang') data[k] = sanitizeText(b[k]);
      if (['Đã duyệt hồ sơ', 'Đang học'].includes(status) && status !== from) { data.duyet_boi = u.entityId; data.duyet_luc = new Date().toISOString(); }
      data.events = [...(Array.isArray(data.events) ? data.events : []), { at: new Date().toISOString(), actor: u.entityId, name, reason, changes: { ...studentChanges(before ?? {}, { classId: classId || null, licenseClass: license, status }), ...(schoolBefore !== schoolAfter ? { 'Trường đào tạo': { from: schoolBefore || '(chưa chọn)', to: schoolAfter || '(chưa chọn)' } } : {}) } }];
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
        phone: phone || null, address: sanitizeText(b.dia_chi) || null, province: b.tinh !== undefined ? cleanProvince(b.tinh) || null : (before?.province ?? null), email: email || null, licenseClass: license || null, classId: classId || null, status,
        tuitionTotal: tuition, feeSchedule: schedule.length ? (schedule as any) : Prisma.DbNull, emergencyName: sanitizeText(b.emergency_name) || null, emergencyPhone: sanitizeText(b.emergency_phone) || null,
        contactChannel: normChannel(b.kenh_nhan_tin !== undefined ? b.kenh_nhan_tin : before?.contactChannel), currentLicense: sanitizeText(b.gplx_cu_hang) || null, courseId, ownerId, data, note: sanitizeTextarea(b.ghi_chu).slice(0, 5000) || null,
        branchId: before && !String(b.chi_nhanh ?? '') ? before.branchId : await this.branches.pick(b.chi_nhanh, before?.branchId ?? 0),
      };
      row.homeProvince = tinhNoiO || before?.homeProvince || null;
      if (viTriDoi) Object.assign(row, { pickupSpot: viTri || null, pickupLat: null, pickupLng: null, pickupSpotAt: viTri ? new Date() : null });   // nhân viên sửa chữ: bỏ tọa độ cũ
      doiNoiO = !!before && (viTriDoi || row.homeProvince !== before.homeProvince || row.address !== before.address || row.province !== before.province || (data.ruoc === 'khong') !== (bd.ruoc === 'khong') || row.fullName !== before.fullName || row.phone !== before.phone);
      if (!id) row.intakeDate = dateToDb(today);
      if (code) row.profileCode = code;
      // Lộ trình đã chốt thuộc khóa cũ (hoặc hạng GPLX cũ) mà hồ sơ đổi sang khóa khác (vd. B số tự động → B số sàn): chốt lại theo khóa mới, nếu không số km/giờ DAT gửi học viên sẽ sai
      const courseChanged = !!courseId && !!before?.curriculumSnapshot && Number((before.curriculumSnapshot as any)?.courseId) > 0 && Number((before.curriculumSnapshot as any).courseId) !== Number(courseId);
      // Đổi "Hạng GPLX đang có" (nâng hạng): dòng DAT áp dụng theo hạng cũ thay đổi (vd. từ B 328 km → từ C1 210 km) nên cũng chốt lại
      const licChanged = !!before?.curriculumSnapshot && String(before.currentLicense ?? '') !== String(row.currentLicense ?? '');
      const snapStale = courseChanged || licChanged;
      if ((status === 'Đang học' && !(before?.curriculumSnapshot)) || (snapStale && ['Đang học', 'Chờ thi'].includes(status))) {   // chốt lộ trình khi bắt đầu học, hoặc ngay khi có lớp/khóa học sau đó
        const rows = await this.progress.curriculumFor({ curriculumSnapshot: null, courseId, currentLicense: row.currentLicense, classId: row.classId, licenseClass: row.licenseClass });
        if (rows.length) row.curriculumSnapshot = { rows, takenAt: new Date().toISOString(), courseId, by: u.entityId };
      }
      const saved = id ? await tx.student.update({ where: { id }, data: row }) : await tx.student.create({ data: row });
      if (!code && !saved.profileCode) await tx.student.update({ where: { id: saved.id }, data: { profileCode: 'HV-' + String(saved.id).padStart(6, '0') } });
      if (username && (account || password.length >= 6)) {
        const hash = password ? hashPassword(password) : account.passwordHash;
        if (account) await tx.account.update({ where: { id: account.id }, data: { username, passwordHash: hash } });
        else await tx.account.create({ data: { username, passwordHash: hash, role: 'hoc_vien', entityId: saved.id } });
      }
      if (feeEditor || oldFees.length) {
        const kept: any[] = [], ids = new Set<number>();
        for (const f of (fees as any).value as any[]) {
          const description = extraFeeDescription(saved.id, f), due = dateToDb(f.due_date);
          if (f.id) {
            const ob = await tx.obligation.findUnique({ where: { id: f.id } });
            if (!ob || ob.direction !== 'income') fail('Khoản phí không hợp lệ.');
            const err = reconcileExtraFee({ amount: Number(ob.amount), settledAmount: Number(ob.settledAmount), dueDate: dbToDate(ob.dueDate), description: ob.description }, { amount: f.amount, due_date: f.due_date, description });
            if (err) fail(err);
            await tx.obligation.update({ where: { id: f.id }, data: { amount: f.amount, dueDate: due, description, counterparty: name.slice(0, 255), status: Number(ob.settledAmount) >= f.amount ? 'settled' : 'open' } });
            ids.add(f.id); kept.push(f);
          } else {
            const ob = await tx.obligation.create({ data: { direction: 'income', counterparty: name.slice(0, 255), description, amount: f.amount, dueDate: due, incurredDate: dateToDb(today), classId: classId || 0, status: 'open', createdBy: u.entityId } });
            ids.add(ob.id); kept.push({ ...f, id: ob.id });
          }
        }
        for (const o of oldFees) {
          if (ids.has(Number(o.id))) continue;
          const ob = await tx.obligation.findUnique({ where: { id: Number(o.id) } });
          if (!ob) continue;
          const err = dropExtraFeeError(Number(ob.settledAmount));
          if (err) fail(err);
          await tx.obligation.update({ where: { id: ob.id }, data: { status: 'cancelled' } });
        }
        await tx.student.update({ where: { id: saved.id }, data: { data: { ...data, extra_fees: kept } } });
      }
      let receiptId = 0;
      if (autoReceipt > 0) {
        const alloc = paymentAllocation(schedule as any, 0, autoReceipt, today);
        const hms = new Date(Date.now() + 7 * 3600e3).toISOString().slice(11, 19);
        const pay = await tx.payment.create({ data: { receiptCode: receiptCode('PT', { date: today, time: hms }, randomBytes(4).toString('hex').slice(0, 6)), studentId: saved.id, amount: autoReceipt, paidDate: dateToDb(depositDate), method: depositMethod, collectorId: u.entityId, data: { note: 'Đóng trước khi tạo hồ sơ', payment_choice: { target: 'deposit', kind: 'tuition', amount: autoReceipt }, payment_allocation: alloc } } });
        await tx.student.update({ where: { id: saved.id }, data: { data: { ...dataOf(await tx.student.findUnique({ where: { id: saved.id }, select: { data: true } })), openingPaid: 0 } } });
        await this.audit.log(u, 'create', 'hoc-phi', pay.id, pay.receiptCode);
        receiptId = pay.id;
      }
      if (b.docs) await this.docs.apply(tx, u, saved.id, b.docs, files, created);
      return { id: saved.id, receiptId, generatedPassword };
    }).catch(async (e) => { await this.pfiles.cleanup(created); throw e; });
    await this.audit.log(u, id ? 'update' : 'create', 'hoc-vien', result.id, name);
    if (doiNoiO) await capNhatDiemDen(this.prisma, { studentIds: [result.id] }).catch(() => undefined);   // buổi DAT sắp tới tự gán lại điểm đến; sheet ghi lại tỉnh, địa chỉ, chỗ đón
    // Chọn học lý thuyết online/trực tiếp → ghi nhận, văn phòng duyệt (ngày nào cũng được) mới xếp (lỗi không làm mất hồ sơ đã lưu).
    let theoryNote = '';
    if (b.ly_thuyet_mode !== undefined && (isTheoryMode(b.ly_thuyet_mode) || b.ly_thuyet_mode === "")) {
      try {
        const r: any = await this.theory.choose(u, result.id, b.ly_thuyet_mode);
        if (r.pending) theoryNote = ` Đã ghi nhận hình thức lý thuyết (${String(r.pendingLabel).toLowerCase()}), chờ duyệt xếp lịch ở mục "Duyệt lịch lý thuyết".`;
        else if (r.changed) theoryNote = ` Đã xếp lại ${r.sessions.length} buổi lý thuyết (${String(r.modeLabel).toLowerCase()}).`;
      } catch (e: any) { theoryNote = " Chưa ghi nhận được hình thức lý thuyết: " + (e?.message ?? "lỗi không xác định"); }
    }
    if (!id) emitHoSoMoi(result.id);   // hồ sơ vừa TẠO: báo n8n gửi tin chào ngay (chạy nền, sau khi đã ghi nhận hình thức lý thuyết)
    const linkNote = cauLink({ ...(await this.linkKhoa.doiChieu([result.id])), khongCo: 0 });   // xếp lớp / đổi trạng thái ngay trong hồ sơ: gửi link học online của khóa
    const phoneNote = b.sdt !== undefined && !normalizePhone(b.sdt) ? ' Lưu ý: hồ sơ chưa có số điện thoại nên hệ thống không nhắn được lịch học qua Zalo, không gửi được tin ZBS và không tra được Zalo của học viên.' : '';
    return { id: result.id, receiptId: result.receiptId, generatedPassword: result.generatedPassword, message: (id ? 'Đã cập nhật học viên.' : (result.receiptId ? 'Đã thêm học viên và lập phiếu thu đóng trước.' : 'Đã thêm học viên.')) + phoneNote + docWarn + theoryNote + linkNote };
  }

  /**
   * Hồ sơ đã có cùng số điện thoại (so 9 số cuối) hoặc CCCD, để báo ngay lúc nhập. Số điện thoại trùng chỉ cảnh báo vì người nhà có thể dùng chung.
   * Hồ sơ ngoài phạm vi của người xem chỉ báo là có, không lộ tên.
   */
  async kiemTrung(u: AuthUser, b: Record<string, any>) {
    if (!isOffice(u)) throw new ForbiddenException('Không có quyền.');
    const bo = Number(b?.bo) || 0, cccd = String(b?.cccd ?? '').replace(/\s+/g, ''), so = String(b?.sdt ?? '').replace(/\D+/g, ''), select = { id: true, fullName: true, profileCode: true, status: true, licenseClass: true, classId: true };
    const tim = async (where: Prisma.StudentWhereInput) => {
      const out: { id: number; ten: string; ma: string; trang_thai: string; hang: string }[] = [];
      for (const s of await this.prisma.student.findMany({ where: { ...where, id: { not: bo } }, select, orderBy: { id: 'desc' }, take: 5 })) {
        const thay = await this.scope.canSeeStudent(u, s);
        out.push(thay ? { id: s.id, ten: s.fullName, ma: s.profileCode ?? '', trang_thai: s.status, hang: s.licenseClass ?? '' } : { id: 0, ten: 'Hồ sơ ngoài phạm vi của bạn', ma: '', trang_thai: '', hang: '' });
      }
      return out;
    };
    return { cccd: /^[0-9]{12}$/.test(cccd) ? await tim({ cccd }) : [], sdt: so.length >= 9 ? await tim({ phone: { endsWith: so.slice(-9) } }) : [] };
  }

  /** Bước hiện tại và việc cần làm tiếp của hồ sơ (chỉ để hiển thị). */
  private async buocCua(s: any, prog: any, paid: number) {
    const d = dataOf(s), now = nowVN(), cfg = await this.theory.config(), today = dateToDb(now.date);
    const cua = { OR: [{ studentId: s.id }, { participants: { some: { studentId: s.id } } }] };
    const [so, toi] = await Promise.all([this.prisma.session.count({ where: cua }), this.prisma.session.findMany({ where: { ...cua, date: { gte: today } }, orderBy: [{ date: 'asc' }, { startTime: 'asc' }], take: 3, select: { date: true, startTime: true, endTime: true, type: true, category: true } })]);
    const hm = `${String(Math.floor(now.minutes / 60)).padStart(2, '0')}:${String(now.minutes % 60).padStart(2, '0')}`, next = toi.find((x) => dbToDate(x.date) > now.date || (x.endTime ?? '') > hm);
    const LOAI: Record<string, string> = { san_tho: 'sân thô', sa_hinh: 'sa hình', duong_truong: 'DAT', thi_thu: 'thi thử' };
    const thieu = ((prog?.items ?? []) as any[]).filter((p) => p.row.bat_buoc && !p.ok), nhom = (p: any) => (p.row.loai === 'ly_thuyet_online' ? 'online' : p.row.loai === 'ly_thuyet' ? 'lt' : p.tracked ? 'th' : 'khac');
    const xongLT = theoryFinished(d.theory, now) || (!!prog?.rows?.length && !thieu.some((p) => nhom(p) === 'lt') && ((prog.items ?? []) as any[]).some((p) => p.row.loai === 'ly_thuyet'));
    const total = Number(s.tuitionTotal);
    return buocHocVien(s.id, {
      status: s.status, phone: s.phone ?? '', license: s.licenseClass ?? '', daDongDot1: firstInstallmentPaid(total, paid, Array.isArray(s.feeSchedule) ? s.feeSchedule : []), conNo: total - paid > 0.5,
      coLyThuyet: cfg.enabled && theoryLicenseOk(cfg, s.licenseClass), daXepLyThuyet: !!d.theory, xongLyThuyet: xongLT, hinhThuc: String(d.theoryChoice?.mode ?? ''), coLich: so > 0,
      buoiToi: next ? { ngay: dbToDate(next.date), gio: next.startTime ?? '', loai: next.type === 'Thực hành' ? LOAI[next.category ?? ''] ?? 'thực hành' : next.type.toLowerCase() } : null,
      thieuOnline: thieu.some((p) => nhom(p) === 'online'), thieuThucHanh: thieu.filter((p) => nhom(p) === 'th').map((p) => p.row.ten), thieuKhac: thieu.filter((p) => nhom(p) === 'khac').map((p) => p.row.ten), coKhoa: !!prog?.rows?.length, bangVe: d.bang?.ve === true,
    });
  }

  /** Hồ sơ dưới dạng meta của bản gốc (tên trường gốc) – đầu vào của các hàm quy định. */
  metaOf(s: any): Meta {
    const d = dataOf(s);
    return { ...d, ghi_chu: s.note ?? '', cccd: s.cccd ?? '', ngay_sinh: dbToDate(s.dob), sdt: s.phone ?? '', dia_chi: s.address ?? '', tinh: s.province ?? '', tinh_noi_o: s.homeProvince ?? '', vi_tri_don: s.pickupSpot ?? '', hang_dang_ky: s.licenseClass ?? '', cccd_ngay_cap: dbToDate(s.cccdIssuedAt), cccd_noi_cap: s.cccdIssuedPlace ?? '', gplx_cu_hang: s.currentLicense ?? '', anh_the_private: s.photoFileId || d.anh_the_private || '', intake_date: dbToDate(s.intakeDate) || d.intake_date || '' };
  }

  /** legal_document_status(...)['ok'] cho từng loại giấy tờ của hồ sơ (id=0: hồ sơ chưa lưu). */
  async submittedMap(db: any, id: number, m: Meta, types: string[]): Promise<Record<string, boolean>> {
    const today = nowVN().date, direct = m.nhan_truc_tiep ?? {};
    const directOk = (r: any) => !!r && typeof r === 'object' && Object.keys(r).length > 0 && !('verified' in r && !r.verified) && (!r.expiry_date || r.expiry_date >= today);
    const latest = async (docType: string) => (id ? (await db.document.findMany({ where: { ownerType: 'student', ownerId: id, documentType: docType, status: { in: ['valid', 'pending'] } }, orderBy: { id: 'desc' } })).sort((a: any, b: any) => Number(b.status === 'valid') - Number(a.status === 'valid'))[0] ?? null : null);
    const valid = (r: any) => !!r && r.status === 'valid' && (!r.expiryDate || dbToDate(r.expiryDate) >= today);
    const out: Record<string, boolean> = {};
    for (const type of types) {
      const online = await latest(type);
      let ok = directOk(direct[type]) || valid(online);
      if (type === 'CCCD') ok = ok || (valid(await latest('CCCD - mặt trước')) && valid(await latest('CCCD - mặt sau')));
      if (type === 'Ảnh 3×4' && !online && (m.anh_the_private || m.anh_the_id)) ok = true;
      out[type] = ok;
    }
    return out;
  }

  /** Điều kiện theo quy định của hồ sơ (legal_student_items) với cấu hình giấy tờ hiện hành. */
  async itemsOf(db: any, id: number, m: Meta, createdDate = '', examDate: string | null = null) {
    const cfg = docRequirements(await this.settings.get<Record<string, string[]>>('dtlx_qldt_document_requirements'));
    const required = documentList(m, cfg).filter((d) => d.required).map((d) => d.type);
    const sub = await this.submittedMap(db, id, m, required);
    return studentItems(m, { today: nowVN().date, createdDate, examDate, cfg, submitted: (t) => !!sub[t], docsComplete: m.giay_to_du?.on === true });
  }

  /** Chuyển "Đang học" → "Chờ thi" bằng một nút khi đã đủ nội dung học bắt buộc (cùng điều kiện với lưu hồ sơ). */
  async markReadyForExam(u: AuthUser, id: number) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const out = await withNamedLock(this.prisma, 'student-save', async (tx) => {
      const s = await tx.student.findUnique({ where: { id } });
      if (!s) throw new NotFoundException('Không tìm thấy học viên.');
      if (s.status !== 'Đang học') fail('Chỉ chuyển Chờ thi cho học viên đang học.');
      const prog = await this.progress.forStudent(id), rows = await this.progress.curriculumFor(s);
      const reasons = curriculumReasons(prog?.items ?? [], rows.length > 0);
      if (reasons.length) fail('Chưa đủ điều kiện: ' + reasons.join('; '));
      const data = dataOf(s), events = Array.isArray(data.events) ? [...data.events] : [];
      events.push({ at: new Date().toISOString(), name: s.fullName, actor: u.entityId, reason: 'Đủ nội dung học, chuyển Chờ thi', changes: { 'Trạng thái': { from: 'Đang học', to: 'Chờ thi' } } });
      data.events = events; data.studentRevision = (Number(data.studentRevision) || 0) + 1;
      await tx.student.update({ where: { id }, data: { status: 'Chờ thi', data } });
      return s.fullName;
    });
    await this.audit.log(u, 'update', 'hoc-vien', id, 'Chuyển sang Chờ thi (đủ nội dung học)');
    return { message: `Đã chuyển ${out} sang Chờ thi. Hồ sơ giấy tờ sẽ được kiểm tra khi lập đợt sát hạch.` };
  }

  /** Học online 120 giờ tại trung tâm: người sắp lịch tick "đã học xong" (ghi đủ giờ yêu cầu) hoặc bỏ tick. */
  /** Nút "Đủ giấy tờ": ghi nhận nhân viên đã nhận và đối chiếu đủ giấy tờ bản giấy (không bắt nhập số/ngày cấp từng giấy). Bỏ đánh dấu để quay lại kiểm tra từng mục. */
  async setDocsComplete(u: AuthUser, id: number, onRaw: unknown) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const s = await this.prisma.student.findUnique({ where: { id } });
    if (!s || !(await this.scope.canSeeStudent(u, s))) throw new NotFoundException('Không tìm thấy học viên hoặc bạn không có quyền thao tác hồ sơ này.');
    const on = onRaw === true || onRaw === 'true' || onRaw === '1' || onRaw === 1, cur = (dataOf(s) as any).giay_to_du?.on === true;
    if (on === cur) return { message: on ? 'Hồ sơ đã được đánh dấu đủ giấy tờ từ trước.' : 'Hồ sơ chưa đánh dấu đủ giấy tờ.', changed: false };
    const data: any = { ...dataOf(s) };
    if (on) data.giay_to_du = { on: true, at: new Date().toISOString(), by: u.entityId }; else delete data.giay_to_du;
    await this.prisma.student.update({ where: { id }, data: { data } });
    await this.audit.log(u, 'update', 'hoc-vien', id, on ? 'Đánh dấu đủ giấy tờ' : 'Bỏ đánh dấu đủ giấy tờ').catch(() => undefined);
    return { message: on ? `Đã đánh dấu ${s.fullName} đủ giấy tờ.` : `Đã bỏ đánh dấu đủ giấy tờ của ${s.fullName}.`, changed: true };
  }

  /** Hồ sơ thử (R6): đánh dấu để n8n/Tổng quan/Học phí phân biệt dữ liệu thử với học viên thật. Không đổi bất kỳ luồng nào khác. */
  async setHoSoThu(u: AuthUser, idsIn: unknown, onRaw: unknown) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const ids = [...new Set((Array.isArray(idsIn) ? idsIn : [idsIn]).map((x) => Math.trunc(Number(x))).filter((n) => n > 0))].slice(0, 500);
    if (!ids.length) fail('Chọn ít nhất một học viên.');
    const on = onRaw === true || onRaw === 'true' || onRaw === '1' || onRaw === 1;
    let changed = 0, skipped = 0;
    for (const id of ids) {
      const s = await this.prisma.student.findUnique({ where: { id } });
      if (!s || !(await this.scope.canSeeStudent(u, s))) { skipped++; continue; }
      const d: any = { ...dataOf(s) };
      if ((d.hoSoThu === true) === on) continue;
      if (on) d.hoSoThu = true; else delete d.hoSoThu;
      await this.prisma.student.update({ where: { id }, data: { data: d } });
      await this.audit.log(u, 'update', 'hoc-vien', id, on ? 'Đánh dấu hồ sơ thử' : 'Bỏ đánh dấu hồ sơ thử').catch(() => undefined);
      changed++;
    }
    return { changed, skipped, message: `Đã ${on ? 'đánh dấu' : 'bỏ đánh dấu'} hồ sơ thử cho ${changed} học viên${skipped ? `, bỏ qua ${skipped} hồ sơ ngoài phạm vi` : ''}.` };
  }

  /**
   * Hồ sơ chưa vào học (Mới tiếp nhận, Chờ bổ sung, Đã duyệt) nhưng ĐÃ có lịch học trong hệ thống: cần chuyển "Đang học" để nhận đủ tin nhắc và được mời học tiếp.
   */
  async canVaoHoc(u: AuthUser) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const today = nowVN().date, rows = await this.prisma.student.findMany({ where: { status: { in: CHUA_VAO_HOC }, OR: [{ participants: { some: {} } }, { sessions: { some: {} } }] }, orderBy: { id: 'desc' }, select: { id: true, fullName: true, profileCode: true, phone: true, licenseClass: true, classId: true, status: true, participants: { select: { session: { select: { date: true, type: true } } } }, sessions: { select: { date: true, type: true } } } }), out: any[] = [];
    for (const s of rows) {
      if (!(await this.scope.canSeeStudent(u, s))) continue;
      const ngay = [...s.participants.map((p) => p.session), ...s.sessions].map((x) => dbToDate(x.date)).sort(), dau = ngay[0], thieu = [...(!s.phone ? ['số điện thoại'] : []), ...(!s.licenseClass ? ['hạng đăng ký'] : [])];
      out.push({ id: s.id, ten: s.fullName, ma: s.profileCode ?? '', sdt: s.phone ?? '', hang: s.licenseClass ?? '', trang_thai: s.status, buoi_dau: dau, da_bat_dau: dau <= today, so_buoi: ngay.length, thieu });
    }
    return { items: out.sort((a, b) => a.buoi_dau.localeCompare(b.buoi_dau) || a.id - b.id) };
  }

  /** Nút "Chuyển sang Đang học": chỉ đổi trạng thái (cùng điều kiện với biểu mẫu sửa hồ sơ), không động tới các ô khác của hồ sơ. */
  async vaoHoc(u: AuthUser, id: number) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch được cho vào học.');
    const ten = await withNamedLock(this.prisma, 'student-save', async (tx) => {
      const s = await tx.student.findUnique({ where: { id } });
      if (!s || !(await this.scope.canSeeClass(u, s.classId))) throw new NotFoundException('Không tìm thấy học viên.');
      if (s.status === 'Đang học') return s.fullName;
      if (!CHUA_VAO_HOC.includes(s.status)) fail(`Hồ sơ đang ở trạng thái "${s.status}" nên không chuyển được ở đây. Mở hồ sơ để xử lý.`);
      if (!s.phone) fail('Hồ sơ chưa có số điện thoại. Mở hồ sơ, nhập số điện thoại rồi chuyển lại.');
      if (!s.licenseClass) fail('Hồ sơ chưa chọn hạng đăng ký. Mở hồ sơ, chọn hạng rồi chuyển lại.');
      const d = dataOf(s), at = new Date().toISOString(), row: any = { status: 'Đang học' };
      row.data = { ...d, ho_so_du: true, duyet_boi: u.entityId, duyet_luc: at, studentRevision: (Number(d.studentRevision) || 0) + 1, events: [...(Array.isArray(d.events) ? d.events : []), { at, actor: u.entityId, name: s.fullName, reason: 'Đã có lịch học, chuyển sang Đang học', changes: studentChanges({ classId: s.classId, licenseClass: s.licenseClass, status: s.status }, { classId: s.classId, licenseClass: s.licenseClass, status: 'Đang học' }) }] };
      if (!s.curriculumSnapshot) { const rows = await this.progress.curriculumFor({ curriculumSnapshot: null, courseId: s.courseId, currentLicense: s.currentLicense, classId: s.classId, licenseClass: s.licenseClass } as any); if (rows.length) row.curriculumSnapshot = { rows, takenAt: at, courseId: s.courseId, by: u.entityId }; }
      await tx.student.update({ where: { id }, data: row });
      return s.fullName;
    });
    await this.audit.log(u, 'update', 'hoc-vien', id, `${ten}: chuyển sang Đang học`).catch(() => undefined);
    return { ok: true, message: `${ten} đã chuyển sang "Đang học".` + cauLink({ ...(await this.linkKhoa.doiChieu([id])), khongCo: 0 }) };
  }

  /** Bằng đã về (R13): nhân viên báo bằng GPLX đã về để n8n báo học viên đến nhận. Bỏ đánh dấu thì n8n ngừng báo. */
  async setBangVe(u: AuthUser, id: number, b: any) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const s = await this.prisma.student.findUnique({ where: { id } });
    if (!s || !(await this.scope.canSeeStudent(u, s))) throw new NotFoundException('Không tìm thấy học viên hoặc bạn không có quyền thao tác hồ sơ này.');
    const on = b?.on === true || b?.on === 'true' || b?.on === '1' || b?.on === 1, d: any = { ...dataOf(s) };
    if (on) {
      const nhanTu = /^\d{4}-\d{2}-\d{2}$/.test(String(b?.nhanTu ?? '')) ? String(b.nhanTu) : '', diaDiem = String(b?.diaDiem ?? '').trim().slice(0, 200);
      const giayTo = (Array.isArray(b?.giayTo) ? b.giayTo : String(b?.giayTo ?? '').split(/[,;\n]/)).map((x: unknown) => String(x).trim()).filter(Boolean).slice(0, 10).map((x: string) => x.slice(0, 80));
      d.bang = { ve: true, at: new Date().toISOString(), by: u.entityId, nhanTu, diaDiem, giayTo };
    } else delete d.bang;
    await this.prisma.student.update({ where: { id }, data: { data: d } });
    await this.audit.log(u, 'update', 'hoc-vien', id, on ? 'Đánh dấu bằng đã về' : 'Bỏ đánh dấu bằng đã về').catch(() => undefined);
    return { message: on ? `Đã ghi nhận bằng của ${s.fullName} đã về.` : `Đã bỏ đánh dấu bằng đã về của ${s.fullName}.`, changed: true };
  }

  /** Đánh dấu hàng loạt (tối đa 500 hồ sơ); hồ sơ ngoài phạm vi hoặc không tồn tại bị bỏ qua. */
  async setDocsCompleteMany(u: AuthUser, idsIn: unknown, on: unknown) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const ids = [...new Set((Array.isArray(idsIn) ? idsIn : []).map((x) => Math.trunc(Number(x))).filter((n) => n > 0))].slice(0, 500);
    if (!ids.length) fail('Chọn ít nhất một học viên.');
    let changed = 0, skipped = 0;
    for (const id of ids) { try { const r = await this.setDocsComplete(u, id, on); if (r.changed) changed++; } catch { skipped++; } }
    return { changed, skipped, message: `Đã ${on === true || on === 'true' || on === '1' || on === 1 ? 'đánh dấu đủ giấy tờ' : 'bỏ đánh dấu đủ giấy tờ'} cho ${changed} học viên${skipped ? `, bỏ qua ${skipped} hồ sơ ngoài phạm vi` : ''}.` };
  }

  /** Học viên treo giờ: nhân viên đánh dấu "đã cấp tài khoản" trên website học của Bộ (n8n ngừng hỏi) hoặc bỏ đánh dấu (n8n hỏi lại khi đến hạn). Chỉ đổi khi đang là da_cap / chua_co / chưa có dấu; câu trả lời "đã có" của học viên giữ nguyên. */
  async setTkTreoGio(u: AuthUser, id: number, onRaw: unknown) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const s = await this.prisma.student.findUnique({ where: { id } });
    if (!s || !(await this.scope.canSeeStudent(u, s))) throw new NotFoundException('Không tìm thấy học viên hoặc bạn không có quyền thao tác hồ sơ này.');
    const on = onRaw === true || onRaw === 'true' || onRaw === '1' || onRaw === 1, cur = String((dataOf(s) as any).tkTreoGio?.trang_thai ?? '');
    if (on && cur === 'da_cap') return { message: 'Hồ sơ đã được đánh dấu đã cấp tài khoản từ trước.', changed: false };
    if (!on && cur !== 'da_cap') return { message: 'Hồ sơ chưa đánh dấu đã cấp tài khoản.', changed: false };
    const data: any = { ...dataOf(s) };
    if (on) data.tkTreoGio = { trang_thai: 'da_cap', at: new Date().toISOString(), nguon: 'nhan_vien', by: u.entityId }; else delete data.tkTreoGio;
    await this.prisma.student.update({ where: { id }, data: { data } });
    await this.audit.log(u, 'update', 'hoc-vien', id, on ? 'Đánh dấu đã cấp tài khoản học treo giờ' : 'Bỏ đánh dấu đã cấp tài khoản học treo giờ').catch(() => undefined);
    return { message: on ? `Đã đánh dấu ${s.fullName} đã được cấp tài khoản học treo giờ.` : `Đã bỏ đánh dấu đã cấp tài khoản của ${s.fullName}.`, changed: true };
  }

  /** Ngày học viên bắt đầu học treo giờ (nhân viên ghi theo sheet hồ sơ); ngày rỗng = xóa. Hiện ở trang Tiến độ và trả cho n8n ở `treo_gio.ngay_bat_dau`. */
  async setTreoGioBatDau(u: AuthUser, id: number, ngayRaw: unknown) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const s = await this.prisma.student.findUnique({ where: { id } });
    if (!s || !(await this.scope.canSeeStudent(u, s))) throw new NotFoundException('Không tìm thấy học viên hoặc bạn không có quyền thao tác hồ sơ này.');
    const ngay = String(ngayRaw ?? '').trim();
    if (ngay && !isDate(ngay)) fail('Ngày bắt đầu học treo giờ không hợp lệ (dạng yyyy-mm-dd).');
    if (ngay && ngay > addDays(nowVN().date, 7)) fail('Ngày bắt đầu học treo giờ không được ở xa trong tương lai.');
    const data: any = { ...dataOf(s) };
    if ((data.treoGioBatDau ?? '') === ngay) return { message: ngay ? 'Ngày bắt đầu học treo giờ đã được ghi từ trước.' : 'Hồ sơ chưa ghi ngày bắt đầu học treo giờ.', changed: false };
    if (ngay) data.treoGioBatDau = ngay; else delete data.treoGioBatDau;
    await this.prisma.student.update({ where: { id }, data: { data } });
    await this.audit.log(u, 'update', 'hoc-vien', id, ngay ? `Ghi ngày bắt đầu học treo giờ ${ngay.split('-').reverse().join('/')}` : 'Xóa ngày bắt đầu học treo giờ').catch(() => undefined);
    return { message: ngay ? `Đã ghi ngày bắt đầu học treo giờ của ${s.fullName}: ${ngay.split('-').reverse().join('/')}.` : `Đã xóa ngày bắt đầu học treo giờ của ${s.fullName}.`, changed: true, ngay };
  }

  async markOnlineDone(u: AuthUser, id: number, on: unknown) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const s = await this.prisma.student.findUnique({ where: { id } });
    if (!s || !(await this.scope.canSeeStudent(u, s))) throw new NotFoundException('Không tìm thấy học viên hoặc bạn không có quyền thao tác hồ sơ này.');
    const row = (await this.progress.curriculumFor(s)).find((r) => r.loai === 'ly_thuyet_online');
    if (!row) fail('Khóa học của học viên không có nội dung học online.');
    const want = on === true || on === 'true' || on === '1' || on === 1, hours = want ? Number(row!.so_luong) : 0;
    const extra: any = { ...((s.data as any) ?? {}) }; delete extra.treoGio;   // nhân viên đã xử lý: bỏ dấu 'học viên tự báo'
    await this.prisma.student.update({ where: { id }, data: { onlineHours: hours, data: extra } });
    await this.audit.log(u, 'update', 'hoc-vien', id, want ? `Xác nhận học xong lý thuyết online ${hours} giờ` : 'Bỏ xác nhận học xong lý thuyết online', { before: Number(s.onlineHours), after: hours });
    return { message: want ? `Đã ghi nhận ${s.fullName} học xong ${hours} giờ lý thuyết online.` : `Đã bỏ ghi nhận học xong lý thuyết online của ${s.fullName}.`, done: want };
  }

  /** Gửi học viên link học online 120 giờ kèm tài khoản đăng nhập (qua app hoặc hàng đợi Zalo). */
  async sendOnlineInfo(u: AuthUser, id: number) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const s = await this.prisma.student.findUnique({ where: { id } });
    if (!s || !(await this.scope.canSeeStudent(u, s))) throw new NotFoundException('Không tìm thấy học viên hoặc bạn không có quyền thao tác hồ sơ này.');
    const lms = (await this.theory.config()).lms, sl = treoGioLink(normalizeSchools(await this.settings.get(SCHOOLS_KEY, null)), await truongCuaKhoa(this.prisma, s.classId), s.data, lms.url);
    const lines = lmsLines({ ...lms, url: sl.link }, s.cccd);
    if (!lines.length) fail('Chưa cấu hình link học online (Cài đặt → Lịch lý thuyết).');
    const sent = await this.notify.send('hoc_vien', id, 'schedule', LMS_TITLE, lines.join('\n'), `lms-${id}-${nowVN().date}`);
    if (sent) await this.audit.log(u, 'update', 'hoc-vien', id, 'Gửi thông tin học online 120 giờ');
    return { message: sent ? `Đã gửi thông tin học online cho ${s.fullName}. Học viên không dùng app sẽ nằm ở Cần báo Zalo để bạn gửi tin.` : 'Hôm nay đã gửi thông tin học online cho học viên này rồi.' };
  }

  /** flow_online_post: nhập số giờ lý thuyết online (chỉ quản trị). */
  async setOnlineHours(u: AuthUser, id: number, b: any) {
    if (!isAdmin(u)) fail('Chỉ tài khoản quản lý cập nhật giờ học online.');
    const s0 = await this.prisma.student.findUnique({ where: { id }, select: { classId: true } });
    if (!s0 || !(await this.scope.canSeeClass(u, s0.classId))) throw new NotFoundException('Không tìm thấy học viên hoặc bạn không có quyền thao tác hồ sơ này.');
    return withNamedLock(this.prisma, 'student-save', async (tx) => {
      const tok = String(b?.operation_token ?? '');
      if (!/^[a-f0-9]{32}$/.test(tok) || (await tx.businessToken.deleteMany({ where: { token: tok } })).count === 0) fail('Biểu mẫu đã xử lý hoặc hết hạn.');
      const p = parseOnlineHours(typeof b?.online_hours === 'object' ? '' : String(b?.online_hours ?? ''));
      if (!p.ok) return fail(p.error);
      const before = await tx.student.findUniqueOrThrow({ where: { id }, select: { onlineHours: true } });
      await tx.student.update({ where: { id }, data: { onlineHours: p.hours } });
      await this.audit.log(u, 'update', 'hoc-vien', id, 'Giờ học online', { before: Number(before.onlineHours), after: p.hours });
      return { message: 'Đã cập nhật giờ học online.' };
    });
  }

  /** Dữ liệu trang chi tiết học viên (views/student-detail.php + legal_render_student). */
  /** eligibility() + profile_ready() cho trang Tiến độ: học viên đủ điều kiện dự thi chưa (kèm lý do). */
  async eligibilityOf(s: any) {
    const d = dataOf(s), m = this.metaOf(s), today = nowVN().date;
    const items = await this.itemsOf(this.prisma, s.id, m, dbToDate(s.createdAt as any));
    const photo = !!s.photoFileId || !!d.anh_the_private || !!(d.nhan_truc_tiep?.['Ảnh 3×4'] && (!('verified' in d.nhan_truc_tiep['Ảnh 3×4']) || d.nhan_truc_tiep['Ảnh 3×4'].verified));
    const prog = await this.progress.forStudent(s.id);
    const tick = await this.submittedMap(this.prisma, s.id, m, ['CCCD', 'Giấy tờ cư trú (người nước ngoài)', 'Giấy khám sức khỏe']);
    const profileOk = profileReady({ foreign: m.quoc_tich === 'Nước ngoài', cu_tru_so: m.cu_tru_so, cccd: s.cccd ?? '', hasPhoto: photo, gks_so: String(m.gks_so ?? ''), gks_han: String(m.gks_han ?? ''), identityTick: !!(m.quoc_tich === 'Nước ngoài' ? tick['Giấy tờ cư trú (người nước ngoài)'] : tick['CCCD']), gksTick: !!tick['Giấy khám sức khỏe'], docsComplete: m.giay_to_du?.on === true }, isDate, today);
    const e = eligibility({ classId: s.classId ?? 0, status: s.status, legalBlocking: items.filter((x: any) => x.blocking).map((x: any) => x.label), profileOk, curriculum: curriculumReasons(prog?.items ?? [], !!prog?.rows.length) });
    return { ...e, profileOk, prog, legal: items };
  }

  /** Điều kiện dự thi chi tiết (đã đủ / chưa đủ) cho người quản lý. Chỉ đọc. */
  async examReadiness(s: any) {
    const e = await this.eligibilityOf(s), a = await this.prisma.payment.aggregate({ where: { studentId: s.id }, _sum: { amount: true }, _count: { _all: true } }), d = dataOf(s);
    const debt = debtOf(Number(s.tuitionTotal), paidAmount(d.openingPaid, Number(a._sum.amount ?? 0), a._count._all, d.paidLegacy));
    const policy = normalizeExamPolicy(await this.settings.get(EXAM_POLICY_KEY, null));
    const r = examChecks({ profileOk: e.profileOk, status: s.status, legal: (e.legal ?? []).map((x: any) => ({ label: x.label, ok: !!x.ok, blocking: !!x.blocking })), curriculum: curriculumChecks(e.prog?.items ?? []), hasCurriculum: !!e.prog?.rows.length, debt, policy });
    const dcDoc = (this.metaOf(s) as any).giay_to_du;
    return { ready: r.ready, checks: r.checks, missing: r.checks.filter((c) => !c.ok).length, policy: policy.debt, docsComplete: dcDoc?.on === true ? { at: String(dcDoc.at ?? ''), by: Number(dcDoc.by) || 0 } : null };
  }

  async detail(u: AuthUser, id: number) {
    const s = await this.prisma.student.findUnique({ where: { id }, include: { class: { select: { name: true } } } });
    // Học viên luôn xem được hồ sơ của chính mình, kể cả khi chưa được xếp lớp.
    const own = isStudent(u) && u.entityId === id;
    if (!s || (!own && !(await this.scope.canSeeStudent(u, s)))) throw new NotFoundException('Không tìm thấy học viên hoặc bạn không có quyền thao tác hồ sơ này.');
    const d = dataOf(s), m = this.metaOf(s), created = dbToDate(s.createdAt as any);
    const items = await this.itemsOf(this.prisma, id, m, created);
    const photo = !!s.photoFileId || !!d.anh_the_private || !!(d.nhan_truc_tiep?.['Ảnh 3×4'] && (!('verified' in d.nhan_truc_tiep['Ảnh 3×4']) || d.nhan_truc_tiep['Ảnh 3×4'].verified));
    const checklist = studentChecklist({ cccd: s.cccd, dob: dbToDate(s.dob), phone: s.phone, address: s.address, licenseClass: s.licenseClass, foreign: m.quoc_tich === 'Nước ngoài', residenceNo: m.cu_tru_so, hasPhoto: photo }, nowVN().date);
    const events = Array.isArray(d.events) ? d.events : [];
    const staffIds = [...new Set<number>([...events.map((e: any) => Number(e.actor) || 0), Number(d.duyet_boi) || 0].filter((x) => x > 0))];
    const names = new Map((await this.prisma.staff.findMany({ where: { id: { in: staffIds } }, select: { id: true, fullName: true } })).map((x) => [x.id, x.fullName]));
    const classIds = [...new Set<number>(events.flatMap((e: any) => ['from', 'to'].map((k) => Number(e.changes?.['Lớp']?.[k]) || 0)).filter((x: number) => x > 0))];
    const cls = new Map((await this.prisma.class.findMany({ where: { id: { in: classIds } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    const vn = (iso?: string) => (iso ? new Date(iso).toLocaleString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }) : '');
    const pay = await this.prisma.payment.findMany({ where: { studentId: id }, orderBy: [{ paidDate: 'desc' }, { id: 'desc' }] });
    const paidTotal = paidAmount(d.openingPaid, pay.reduce((a, p) => a + Number(p.amount), 0), pay.length, d.paidLegacy), today = nowVN().date;
    const obs = new Map((await this.prisma.obligation.findMany({ where: { id: { in: (Array.isArray(d.extra_fees) ? d.extra_fees : []).map((f: any) => Number(f.id) || 0) } } })).map((o) => [o.id, o]));
    const extra = (Array.isArray(d.extra_fees) ? d.extra_fees : []).flatMap((f: any) => { const o = obs.get(Number(f.id)); if (!o || o.status === 'cancelled') return []; const amount = Number(o.amount), settled = Number(o.settledAmount); return [{ type: f.type, due: dbToDate(o.dueDate), amount, settled, remaining: Math.max(0, amount - settled), status: extraFeeStatus(amount, settled, dbToDate(o.dueDate), today), note: f.note ?? '' }]; });
    const fees = { total: Number(s.tuitionTotal), paid: paidTotal, schedule: scheduleBalance(Array.isArray(s.feeSchedule) ? (s.feeSchedule as any) : [], paidTotal, today), extra, receipts: pay.map((p) => ({ code: p.receiptCode, date: dbToDate(p.paidDate), amount: Number(p.amount), method: p.method ?? '', note: (p.data as any)?.note ?? '', allocation: allocationLabel((p.data as any)?.allocation) })) };
    let courseId = s.courseId ?? 0;
    if (!courseId && s.classId) courseId = (await this.prisma.class.findUnique({ where: { id: s.classId }, select: { courseId: true } }))?.courseId ?? 0;
    if (!courseId && s.licenseClass) courseId = (await this.prisma.course.findFirst({ where: { licenseClass: s.licenseClass, status: { in: ['publish', 'draft'] } }, orderBy: { id: 'asc' }, select: { id: true } }))?.id ?? 0;
    const course = courseId ? await this.prisma.course.findUnique({ where: { id: courseId }, select: { id: true, title: true } }) : null;
    const prog = course ? await this.progress.forStudent(id) : null;
    const curriculum = { course: course ? { id: course.id, title: course.title } : null, upgradeFrom: m.gplx_cu_hang ?? '', hasRows: !!prog?.rows.length, lines: (prog?.items ?? []).map(curriculumLine), onlineHours: Number(s.onlineHours), canEditOnline: isAdmin(u), token: '' };
    const defBranch = await this.branches.defaultId();
    const truongs = normalizeSchools(await this.settings.get(SCHOOLS_KEY, null)), truong = treoGioLink(truongs, await truongCuaKhoa(this.prisma, s.classId), d, '');
    return {
      buoc: isOffice(u) && !own ? await this.buocCua(s, prog, paidTotal) : null,
      examReadiness: isOffice(u) && !own ? await this.examReadiness(s) : null,
      zaloOa: isOffice(u) && !own ? (await this.zalo.trangThai([id])).get(id) : null,
      hoSoThu: isOffice(u) && !own ? d.hoSoThu === true : false, bang: isOffice(u) && !own && d.bang?.ve === true ? { at: String(d.bang.at ?? ''), nhanTu: String(d.bang.nhanTu ?? ''), diaDiem: String(d.bang.diaDiem ?? ''), giayTo: Array.isArray(d.bang.giayTo) ? d.bang.giayTo : [] } : null,
      fees, curriculum: { ...curriculum, token: (await this.operationToken(u)).token }, id, name: s.fullName, code: s.profileCode ?? '', status: s.status, className: s.class?.name ?? '', approver: names.get(Number(d.duyet_boi)) ?? '', approvedAt: vn(d.duyet_luc),
      meta: { truong: (truong.school ?? schoolOf(truongs, d))?.name ?? '', truong_theo_khoa: truong.theoKhoa ? '1' : '', ngay_nhap: s.createdAt.toISOString(), cccd: m.cccd, ngay_sinh: m.ngay_sinh, gioi_tinh: s.gender ?? '', sdt: m.sdt, email: s.email ?? '', dia_chi: m.dia_chi, tinh_noi_o: m.tinh_noi_o, tinh_noi_o_goi_y: noiOCua(s, await ruocCfg(this.prisma)).goiY, vi_tri_don: m.vi_tri_don, vi_tri_don_toa_do: s.pickupLat != null && s.pickupLng != null ? `${s.pickupLat},${s.pickupLng}` : '', hang_dang_ky: m.hang_dang_ky, gks_so: d.gks_so ?? '', gks_han: d.gks_han ?? '', gplx_so: d.gplx_so ?? '', gplx_ngay_cap: d.gplx_ngay_cap ?? '', source: d.source ?? '', ghi_chu: s.note ?? '', chi_nhanh: (await this.branches.all()).find((b) => b.id === (s.branchId || defBranch))?.name ?? '' },
      checklist, items, isNew: isNewMeta(m, created), upgrade: upgradeNeed(m) !== null, documents: await this.docs.list(this.prisma, id, m), operationToken: (await this.operationToken(u)).token,
      events: [...events].reverse().map((e: any) => ({ at: vn(e.at), actor: names.get(Number(e.actor)) ?? '', reason: e.reason ?? '', lines: Object.entries(e.changes ?? {}).map(([label, c]: [string, any]) => { let from = c.from, to = c.to; if (label === 'Lớp') { from = from ? cls.get(Number(from)) ?? '' : 'Chưa xếp lớp'; to = to ? cls.get(Number(to)) ?? '' : 'Chưa xếp lớp'; } return `${label}: ${from} → ${to}`; }) })),
    };
  }

  /** Dữ liệu để in đơn Phụ lục X / bản khai Phụ lục XI (legal_render_form). */
  async printData(u: AuthUser, id: number) {
    const s = await this.prisma.student.findUnique({ where: { id } });
    if (!s || !(await this.scope.canSeeClass(u, s.classId))) throw new NotFoundException('Không tìm thấy học viên hoặc bạn không có quyền thao tác hồ sơ này.');
    return { name: s.fullName, meta: this.metaOf(s) };
  }

  private async paidOf(db: any, s: any) {
    const a = await db.payment.aggregate({ where: { studentId: s.id }, _sum: { amount: true }, _count: { _all: true } });
    return paidAmount(dataOf(s).openingPaid, Number(a._sum.amount ?? 0), a._count._all, dataOf(s).paidLegacy);
  }

  /** student_future_sessions_message: buổi đã xếp riêng sắp tới (chưa điểm danh) trong lớp hiện tại. */
  async futureSessionsMessage(db: any, studentId: number, classId: number | null): Promise<string> {
    if (!classId) return '';
    const rows = await db.session.findMany({ where: { classId, date: { gte: dateToDb(nowVN().date) }, participants: { some: { studentId, kind: 'participant' } }, attendance: { none: { studentId } } }, orderBy: { date: 'asc' }, select: { date: true } });
    if (!rows.length) return '';
    const ds = rows.slice(0, 4).map((r: any) => { const d = dbToDate(r.date); return `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`; });
    return `Học viên còn ${rows.length} buổi đã xếp riêng sắp tới (${ds.join(', ')}${rows.length > 4 ? '…' : ''}). Hãy hủy hoặc bỏ học viên khỏi các buổi này trước khi đổi lớp, bảo lưu hoặc cho nghỉ.`;
  }
}
