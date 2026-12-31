import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../common/settings.service';
import { TestEnvService } from '../common/test-env.service';
import { INACTIVE_STATUSES } from '../common/constants';
import { hangLabel, hvIdOf } from '../common/n8n-api';
import { KhoaInfo, khoaOf, khoaTinNhan, thangThi } from '../common/khoa-info';
import { cccdCuoi, taiKhoanCccd } from '../common/tin-text';
import { KHAI_GIANG_SU_KIEN, THONG_BAO_KHOA_JOB, normalizeN8nRules, normalizeTkConfig, tkActiveLink } from '../common/n8n-jobs';
import { SCHOOLS_KEY, School, normalizeSchools, schoolOf, treoGioLink } from '../common/schools';
import { onKhaiGiang } from '../common/hook-bus';
import { N8nXacNhanService } from './n8n-xac-nhan.service';

/**
 * Tin khai giảng của khóa (loại `thong_bao_khoa`): mỗi học viên đang học trong lớp một việc cho mỗi đợt nhân viên đã bấm gửi.
 * Có địa chỉ webhook khóa thì gửi NGAY (thử lại 3 lần, hết cách vào API 1); không thì chỉ vào API 1.
 */
@Injectable()
export class N8nKhoaService implements OnApplicationBootstrap, OnApplicationShutdown {
  private log = new Logger('TinKhaiGiang');
  constructor(private prisma: PrismaService, private settings: SettingsService, private testEnv: TestEnvService, private xacNhan: N8nXacNhanService) {}
  onApplicationBootstrap() { onKhaiGiang((id) => void this.sendNow(id).catch((e) => this.log.warn(`Gửi tin khai giảng lỗi: ${String(e?.message ?? e).slice(0, 120)}`))); }
  onApplicationShutdown() { onKhaiGiang(null); }

  /** Cài đặt dùng để soạn tin: trường, link chung, mật khẩu (rỗng = không gửi kèm). */
  async nguon() {
    const tk = normalizeTkConfig(await this.settings.get('n8n_tk_treo_gio', null)), rules = normalizeN8nRules(await this.settings.get('n8n_rules', null));
    return { rules, schools: normalizeSchools(await this.settings.get(SCHOOLS_KEY, null)), link: tkActiveLink(tk), matKhau: rules.xacNhanLich.guiMatKhauKhaiGiang ? tk.matKhau : '' };
  }
  /** Nội dung tin của một học viên. Trường của khóa (nếu chọn và có link) được ưu tiên; không thì trường đã chọn trên hồ sơ; không thì link chung đang dùng. */
  soan(s: { fullName: string; cccd: string | null; data: unknown }, c: { name: string; k: KhoaInfo }, n: { schools: School[]; link: string; matKhau: string }) {
    const cs = c.k.truongId ? n.schools.find((x) => x.id === c.k.truongId) ?? null : null, own = treoGioLink(n.schools, s.data, n.link);
    const truong = (cs?.link ? cs : own.school ?? schoolOf(n.schools, s.data))?.name ?? '', link = cs?.link ? cs.link : own.link;
    return { truong, link, tin: khoaTinNhan({ hoTen: s.fullName, tenKhoa: c.name, khoa: c.k, truong, link, cccd: s.cccd ?? '', matKhau: n.matKhau }) };
  }

  /** Việc của các lớp đã bấm gửi; `onlyClass` giới hạn một lớp. Việc đã báo xong (API 2) hoặc đang / đã gửi qua webhook thì không trả. */
  async jobs(zaloBy: Map<number, string>, onlyClass = 0): Promise<any[]> {
    const classes = (await this.prisma.class.findMany({ where: { status: 'Đang mở', ...(onlyClass ? { id: onlyClass } : {}) }, select: { id: true, name: true, data: true } })).map((c) => ({ id: c.id, name: c.name, k: khoaOf(c.data) })).filter((c) => c.k.dot > 0);
    if (!classes.length) return [];
    const nguon = await this.nguon(), matKhau = nguon.matKhau;   // mặc định không gửi kèm mật khẩu
    const students = await this.prisma.student.findMany({ where: { classId: { in: classes.map((c) => c.id) }, status: { notIn: INACTIVE_STATUSES } }, select: { id: true, fullName: true, phone: true, cccd: true, licenseClass: true, classId: true, data: true }, orderBy: { id: 'asc' } });
    const byClass = new Map(classes.map((c) => [c.id, c])), code = (s: (typeof students)[number]) => { const c = byClass.get(s.classId!)!; return `${THONG_BAO_KHOA_JOB}:${hvIdOf(s.id)}:${c.id}-${c.k.dot}`; };
    const codes = students.map(code), done = new Set<string>();
    if (codes.length) {
      for (const j of await this.prisma.n8nJob.findMany({ where: { ok: true, kind: THONG_BAO_KHOA_JOB, jobCode: { in: codes } }, select: { jobCode: true } })) done.add(j.jobCode);
      for (const r of await this.prisma.xacNhanLich.findMany({ where: { maViec: { in: codes }, status: { in: ['cho', 'da_gui', 'xong'] } }, select: { maViec: true } })) done.add(r.maViec);
    }
    const out: any[] = [];
    for (const s of students) {
      const c = byClass.get(s.classId!)!, ma = code(s); if (done.has(ma)) continue;
      const { truong, link, tin } = this.soan(s, c, nguon);
      out.push({ ma_viec: ma, loai: THONG_BAO_KHOA_JOB, doi_tuong: 'hoc_vien', hv_id: hvIdOf(s.id), ho_ten: s.fullName, sdt: s.phone ?? '', zalo_id: zaloBy.get(s.id) ?? '', hang: hangLabel(s.licenseClass, undefined), lan: c.k.dot,
        du_lieu: { khoa: c.name, ngay_ly_thuyet_online: c.k.ltOnline, ngay_chay_dat: c.k.datTu, thang_thi: thangThi(c.k), ngay_thi_tot_nghiep: c.k.thiTn, ngay_thi_sat_hach: c.k.thiSh, ghi_chu: c.k.ghiChu, truong, link, ten_dang_nhap_kieu: 'so_cccd', tai_khoan: taiKhoanCccd(s.cccd), cccd_4_so_cuoi: cccdCuoi(s.cccd), ...(matKhau ? { mat_khau: matKhau } : {}), tin_nhan: tin } });
    }
    return out;
  }

  /** Gửi ngay qua webhook (khi loại tin bật và đã nhập địa chỉ webhook khóa). Trả số việc đã đưa vào hàng gửi. */
  async sendNow(classId: number): Promise<number> {
    const rules = normalizeN8nRules(await this.settings.get('n8n_rules', null));
    if (!rules.loaiBat[THONG_BAO_KHOA_JOB] || !rules.xacNhanLich.webhookKhoa) return 0;
    const zaloBy = new Map<number, string>();
    for (const z of await this.prisma.zaloContact.findMany({ where: { studentId: { gt: 0 }, following: true }, orderBy: [{ lastInteractAt: 'desc' }, { id: 'desc' }], select: { studentId: true, userId: true } })) if (!zaloBy.has(z.studentId)) zaloBy.set(z.studentId, z.userId);
    let n = 0; const ds = await this.jobs(zaloBy, classId), gui = await this.testEnv.duocGui(ds.map((j) => parseInt(String(j.hv_id), 36)));
    for (const j of ds) {
      if (!gui.has(parseInt(String(j.hv_id), 36))) continue;
      const sid = parseInt(String(j.hv_id), 36), thu = (await this.prisma.student.findUnique({ where: { id: sid }, select: { data: true } }))?.data as any;
      const payload = { request_id: `kg-${j.ma_viec}`, su_kien: KHAI_GIANG_SU_KIEN, job_id: j.ma_viec, kenh_gui: rules.kenhGui[THONG_BAO_KHOA_JOB] ?? 'oa_zbs', ho_so_thu: thu?.hoSoThu === true, ...j };
      const row = await this.prisma.xacNhanLich.upsert({ where: { maViec: j.ma_viec }, create: { maViec: j.ma_viec, studentId: sid, suKien: KHAI_GIANG_SU_KIEN, nguon: 'nhan_vien', payload: payload as any, status: 'cho', nextAt: new Date() }, update: {} });
      if (row.status !== 'cho') continue;
      await this.xacNhan.send(row.id); n++;
    }
    return n;
  }
}
