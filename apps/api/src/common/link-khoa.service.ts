import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from './settings.service';
import { NotifyService } from './notify.service';
import { ProgressService } from './progress.service';
import { TestEnvService } from './test-env.service';
import { ACTIVE_FOR_TRAINING, INACTIVE_STATUSES } from './constants';
import { CHUA_VAO_HOC, KetQuaLink, LMS_TITLE, LOAI_TIN_LINK, TinLmsCu, daCoLink, hashTin, khoaLinkKey, laTinLink, lanKe, ngayNhanLink, truongCuaKey } from './link-khoa';
import { School, SCHOOLS_KEY, normalizeSchools, truongCoLink, truongCuaHocVien } from './schools';
import { DEFAULT_THEORY, LmsCfg, THEORY_KEY, lmsLines, normalizeTheoryConfig } from './theory';
import { khoaOf } from './khoa-info';
import { hvIdOf } from './n8n-api';
import { normalizeN8nRules } from './n8n-jobs';
import { KHONG_HANG_A, laHangA } from './pham-vi-gui';
import { QueueItem } from './zalo-queue';

interface CauHinh { lms: LmsCfg; schools: School[]; /** Loại tin link_treo_gio đang bật; tắt thì chỉ tự gửi cho hồ sơ thử. */ bat: boolean; kemMatKhau: boolean }
type Lop = { data: unknown; status: string } | null;

/**
 * Gửi link học online 120 giờ (treo giờ) khi ĐÃ XÁC ĐỊNH ĐƯỢC TRƯỜNG của học viên: trường của khóa, chưa có thì trường trong hồ sơ (chốt 02/01/2027).
 * `doiChieu` so học viên với trường hiện tại: thiếu tin thì tạo, tin còn chờ mà đã đổi trường thì thu lại, link đổi thì gửi lại một lần.
 * Gọi lại bao nhiêu lần cũng không gửi trùng. Không đụng link Zoom của 6 buổi lý thuyết.
 */
@Injectable()
export class LinkKhoaService {
  private log = new Logger('LinkKhoa');
  constructor(private prisma: PrismaService, private settings: SettingsService, private notify: NotifyService, private progress: ProgressService, private testEnv: TestEnvService) {}

  private async cauHinh(): Promise<CauHinh> {
    const r = normalizeN8nRules(await this.settings.get('n8n_rules', null));
    return { lms: normalizeTheoryConfig(await this.settings.get(THEORY_KEY, DEFAULT_THEORY)).lms, schools: normalizeSchools(await this.settings.get(SCHOOLS_KEY, null)), bat: r.loaiBat[LOAI_TIN_LINK] === true, kemMatKhau: r.xacNhanLich.guiMatKhauKhaiGiang };
  }
  private tin(c: CauHinh, link: string, cccd: string | null) { return lmsLines({ ...c.lms, url: link }, cccd, c.kemMatKhau).join('\n'); }
  /** Nội dung tin link (dùng chung cho tin tự gửi và nút gửi tay); rỗng nếu chưa có link. */
  async soan(link: string, cccd: string | null): Promise<string> { return this.tin(await this.cauHinh(), link, cccd); }
  /** Trường để TỰ gửi; lớp đã kết thúc thì không tự gửi nữa. */
  private truong(c: CauHinh, lop: Lop, data: unknown): School | null { return lop && lop.status !== 'Đang mở' ? null : truongCuaHocVien(c.schools, khoaOf(lop?.data).truongId, data); }

  /** Nội dung tin theo trường hiện tại (làm mới tin đang chờ); null = không còn xác định được trường. */
  async noiDung(studentId: number): Promise<string | null> {
    const s = await this.prisma.student.findUnique({ where: { id: studentId }, select: { cccd: true, data: true, class: { select: { data: true, status: true } } } });
    const c = await this.cauHinh(), t = s ? this.truong(c, s.class, s.data) : null;
    return s && t ? this.tin(c, t.link, s.cccd) : null;
  }

  /** Các tin link đã tạo cho từng học viên, cũ trước. Kèm nhật ký gửi để học viên xóa thông báo trong ứng dụng cũng không bị gửi lại. */
  private async lichSu(ids: number[]): Promise<Map<number, TinLmsCu[]>> {
    const where = { recipientRole: 'hoc_vien', recipientId: { in: ids }, title: LMS_TITLE }, sel = { recipientId: true, sourceKey: true, message: true, createdAt: true } as const;
    const [tb, nk] = await Promise.all([this.prisma.notification.findMany({ where, orderBy: { id: 'asc' }, select: sel }), this.prisma.notificationDelivery.findMany({ where, orderBy: { id: 'asc' }, select: sel })]);
    const co = new Set<string>(), rows = [...tb, ...nk].filter((x) => { const k = `${x.recipientId}|${x.sourceKey ?? ''}`; return co.has(k) ? false : !!co.add(k); }).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    const out = new Map<number, TinLmsCu[]>(); for (const x of rows) out.set(x.recipientId, [...(out.get(x.recipientId) ?? []), { sourceKey: x.sourceKey, message: x.message }]);
    return out;
  }

  /** Đối chiếu; lỗi không được làm hỏng nghiệp vụ gọi vào. */
  async doiChieu(studentIds: number[]): Promise<KetQuaLink> {
    const kq: KetQuaLink = { gui: 0, tay: 0, cho: 0, tat: 0, khongCo: 0 }, ids = [...new Set(studentIds)].filter((x) => x > 0);
    if (!ids.length) return kq;
    try {
      const c = await this.cauHinh(), duoc = await this.testEnv.duocGui(ids), cu = await this.lichSu(ids);
      const rows = await this.prisma.student.findMany({ where: { id: { in: ids } }, orderBy: { id: 'asc' }, select: { id: true, status: true, cccd: true, licenseClass: true, data: true, class: { select: { data: true, status: true } } } });
      for (const s of rows) {
        const t = INACTIVE_STATUSES.includes(s.status) ? null : this.truong(c, s.class, s.data), tuGui = c.bat || (s.data as any)?.hoSoThu === true;
        let ds = cu.get(s.id) ?? [];
        const giu = tuGui ? t?.id ?? 0 : 0;                                    // loại tin đang tắt: thu lại tin tự tạo còn chờ
        if (ds.some((x) => truongCuaKey(x.sourceKey ?? '') && truongCuaKey(x.sourceKey ?? '') !== giu)) { const bo = await this.thuLai(s.id, giu); ds = ds.filter((x) => !bo.includes(x.sourceKey ?? '')); }
        if (!t || laHangA(s.licenseClass) || daCoLink(ds, t.id, t.link)) continue;
        // Hồ sơ ngoài phạm vi gửi tự động: chỉ giao nhân viên gửi khi khóa có trường; sửa hồ sơ cũ không sinh thêm việc
        if (!duoc.has(s.id) && !truongCoLink(c.schools, khoaOf(s.class?.data).truongId)) continue;
        const online = (await this.progress.forStudent(s.id))?.items.find((x) => x.row.loai === 'ly_thuyet_online');
        if (!online) { kq.khongCo++; continue; }
        if (online.ok) continue;                                               // đã đủ giờ
        if (!ACTIVE_FOR_TRAINING.includes(s.status)) { if (CHUA_VAO_HOC.includes(s.status)) kq.cho++; continue; }   // chưa vào học: gửi sau khi chuyển "Đang học"
        if (!tuGui) { kq.tat++; continue; }
        if (await this.notify.send('hoc_vien', s.id, 'schedule', LMS_TITLE, this.tin(c, t.link, s.cccd), khoaLinkKey(s.id, t.id, lanKe(ds, t.id)))) { if (duoc.has(s.id)) kq.gui++; else kq.tay++; }
      }
    } catch (e: any) { this.log.warn('Không đối chiếu được link học online: ' + (e?.message ?? e)); }
    return kq;
  }

  /** Thu lại tin tự gửi còn nằm chờ trong "Cần báo Zalo" mà không đúng trường `giu` (0 = mọi trường). Tin đã gửi đi thì giữ nguyên lịch sử. */
  private async thuLai(studentId: number, giu: number): Promise<string[]> {
    const bo: string[] = [], sai = (k: string) => { const t = truongCuaKey(k); return t > 0 && t !== giu; };
    for (const v of await this.prisma.zaloTask.findMany({ where: { studentId, status: 'pending' } })) {
      const items = Array.isArray(v.items) ? (v.items as unknown as QueueItem[]) : [], con = items.filter((x) => !sai(x.key));
      if (con.length === items.length) continue;
      bo.push(...items.filter((x) => sai(x.key)).map((x) => x.key));
      if (con.length) await this.prisma.zaloTask.update({ where: { id: v.id }, data: { items: con as any } });
      else await this.prisma.zaloTask.updateMany({ where: { id: v.id, status: 'pending' }, data: { status: 'skipped', doneBy: 0, doneAt: new Date(), note: 'Học viên đổi trường, hoặc loại tin link học online đã tắt, trước khi gửi' } });
    }
    if (bo.length) {
      const where = { recipientRole: 'hoc_vien', recipientId: studentId, sourceKey: { in: bo } };
      await this.prisma.notification.deleteMany({ where });
      await this.prisma.notificationDelivery.deleteMany({ where: { ...where, status: { not: 'sent' } } });
    }
    return bo;
  }

  /** Mọi học viên của một khóa (cùng người vừa gỡ ra). */
  async doiChieuKhoa(classId: number, them: number[] = []): Promise<KetQuaLink> {
    return this.doiChieu([...(await this.prisma.student.findMany({ where: { classId }, select: { id: true } })).map((s) => s.id), ...them]);
  }

  /**
   * Ngày học viên NHẬN tin link của trường đang học: n8n báo gửi được (OA, ZBS), nhân viên bấm "Đã báo" / "Gửi ngay", hoặc ứng dụng đã đẩy thông báo.
   * Không có trong kết quả = chưa nhận.
   */
  async ngayNhan(students: { id: number; khoaTruongId: number; data: unknown }[]): Promise<Map<number, Date>> {
    const ids = students.map((s) => s.id), out = new Map<number, Date>(); if (!ids.length) return out;
    const { schools } = await this.cauHinh(), cu = await this.lichSu(ids), co = [...cu.keys()]; if (!co.length) return out;
    const nhan = new Map<number, Map<string, Date>>();
    const ghi = (id: number, key: string, at: Date | null) => { if (!key || !at) return; const m = nhan.get(id) ?? new Map<string, Date>(); if (!m.has(key) || m.get(key)! < at) m.set(key, at); nhan.set(id, m); };
    const [viec, tay, app] = await Promise.all([
      this.prisma.n8nJob.findMany({ where: { kind: 'thong_bao', ok: true, channel: { in: ['oa', 'zbs'] }, studentId: { in: co } }, select: { studentId: true, jobCode: true, sentAt: true } }),
      this.prisma.zaloTask.findMany({ where: { studentId: { in: co }, status: 'done', doneBy: { gt: 0 } }, select: { studentId: true, items: true, doneAt: true } }),
      this.prisma.notificationDelivery.findMany({ where: { recipientRole: 'hoc_vien', recipientId: { in: co }, title: LMS_TITLE, status: 'sent' }, select: { recipientId: true, sourceKey: true, createdAt: true } }),
    ]);
    for (const j of viec) { const k = cu.get(j.studentId)!.find((x) => x.sourceKey && j.jobCode.startsWith(`thong_bao:${hvIdOf(j.studentId)}:`) && j.jobCode.endsWith('-' + hashTin([x.sourceKey]))); if (k) ghi(j.studentId, k.sourceKey!, j.sentAt); }
    for (const t of tay) for (const x of Array.isArray(t.items) ? (t.items as unknown as QueueItem[]) : []) if (laTinLink(x)) ghi(t.studentId, x.key, t.doneAt);
    for (const a of app) ghi(a.recipientId, a.sourceKey ?? '', a.createdAt);
    for (const s of students) { const d = ngayNhanLink(cu.get(s.id) ?? [], nhan.get(s.id) ?? new Map(), truongCuaHocVien(schools, s.khoaTruongId, s.data)); if (d) out.set(s.id, d); }
    return out;
  }

  /** Học viên đang học, có phần học online 120 giờ chưa xong mà khóa và hồ sơ đều chưa có trường kèm link. `tuDong`: chỉ người trong phạm vi gửi tự động. */
  async chuaTruong(loc: { ids?: number[]; classIds?: number[]; tuDong?: boolean } = {}): Promise<{ id: number; fullName: string; classId: number | null }[]> {
    const { schools } = await this.cauHinh();
    const rows = (await this.prisma.student.findMany({ where: { AND: [KHONG_HANG_A, { status: { in: [...ACTIVE_FOR_TRAINING, ...CHUA_VAO_HOC] }, onlineHours: { lt: 120 }, ...(loc.ids ? { id: { in: loc.ids } } : {}), ...(loc.classIds ? { classId: { in: loc.classIds } } : {}) }] }, orderBy: { id: 'desc' }, select: { id: true, fullName: true, classId: true, data: true, curriculumSnapshot: true, courseId: true, currentLicense: true, licenseClass: true, class: { select: { data: true } } } }))
      .filter((s) => !truongCuaHocVien(schools, khoaOf(s.class?.data).truongId, s.data));
    const duoc = loc.tuDong ? await this.testEnv.duocGui(rows.map((r) => r.id)) : null, out: { id: number; fullName: string; classId: number | null }[] = [];
    for (const s of rows) if (!duoc || duoc.has(s.id)) { if ((await this.progress.curriculumFor(s as any)).some((r) => r.loai === 'ly_thuyet_online')) out.push({ id: s.id, fullName: s.fullName, classId: s.classId }); }
    return out;
  }

  /** Câu nhắc khi khóa còn học viên chưa biết trường; rỗng nếu đủ. */
  async nhacTruong(classId: number): Promise<string> {
    const k = await this.prisma.class.findUnique({ where: { id: classId }, select: { status: true } });
    if (!k || k.status !== 'Đang mở') return '';
    const n = (await this.chuaTruong({ classIds: [classId] })).length;
    return n ? ` Còn ${n} học viên chưa có trường nên chưa được gửi link học online: chọn trường cho khóa, hoặc chọn trong từng hồ sơ.` : '';
  }
}
