import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from './settings.service';
import { NotifyService } from './notify.service';
import { ProgressService } from './progress.service';
import { TestEnvService } from './test-env.service';
import { ACTIVE_FOR_TRAINING, INACTIVE_STATUSES } from './constants';
import { KetQuaLink, LMS_TITLE, TinLmsCu, daCoLink, khoaLinkKey, lanKe, truongCuaKey } from './link-khoa';
import { School, SCHOOLS_KEY, normalizeSchools, truongCoLink } from './schools';
import { DEFAULT_THEORY, LmsCfg, THEORY_KEY, lmsLines, normalizeTheoryConfig } from './theory';
import { CHUA_VAO_HOC } from './link-khoa';
import { khoaOf } from './khoa-info';
import { laHangA } from './pham-vi-gui';
import { QueueItem } from './zalo-queue';

/**
 * Gửi link học online 120 giờ (treo giờ) khi học viên được xếp vào khóa ĐÃ CHỌN TRƯỜNG (trung tâm chốt 02/01/2027).
 * `doiChieu` so học viên với khóa hiện tại: thiếu tin thì tạo, tin còn chờ mà khóa đã đổi trường / học viên đã ra khỏi khóa thì thu lại.
 * Gọi lại bao nhiêu lần cũng không gửi trùng. Không đụng link Zoom của 6 buổi lý thuyết.
 */
@Injectable()
export class LinkKhoaService {
  private log = new Logger('LinkKhoa');
  constructor(private prisma: PrismaService, private settings: SettingsService, private notify: NotifyService, private progress: ProgressService, private testEnv: TestEnvService) {}

  private async cauHinh(): Promise<{ lms: LmsCfg; schools: School[] }> {
    return { lms: normalizeTheoryConfig(await this.settings.get(THEORY_KEY, DEFAULT_THEORY)).lms, schools: normalizeSchools(await this.settings.get(SCHOOLS_KEY, null)) };
  }
  private tin(lms: LmsCfg, link: string, cccd: string | null) { return lmsLines({ ...lms, url: link }, cccd).join('\n'); }

  /** Nội dung tin theo khóa hiện tại (làm mới tin đang chờ); null = học viên không còn ở khóa có trường. */
  async noiDung(studentId: number): Promise<string | null> {
    const s = await this.prisma.student.findUnique({ where: { id: studentId }, select: { cccd: true, class: { select: { data: true, status: true } } } });
    const c = await this.cauHinh(), t = s?.class?.status === 'Đang mở' ? truongCoLink(c.schools, khoaOf(s.class.data).truongId) : null;
    return s && t ? this.tin(c.lms, t.link, s.cccd) : null;
  }

  /** Đối chiếu; lỗi không được làm hỏng nghiệp vụ gọi vào. */
  async doiChieu(studentIds: number[]): Promise<KetQuaLink> {
    const kq: KetQuaLink = { gui: 0, tay: 0, cho: 0, khongCo: 0 }, ids = [...new Set(studentIds)].filter((x) => x > 0);
    if (!ids.length) return kq;
    try {
      const c = await this.cauHinh(), duoc = await this.testEnv.duocGui(ids);
      const rows = await this.prisma.student.findMany({ where: { id: { in: ids } }, orderBy: { id: 'asc' }, select: { id: true, status: true, cccd: true, licenseClass: true, class: { select: { data: true, status: true } } } });
      const cu = new Map<number, TinLmsCu[]>();
      for (const n of await this.prisma.notification.findMany({ where: { recipientRole: 'hoc_vien', recipientId: { in: ids }, title: LMS_TITLE }, orderBy: { id: 'asc' }, select: { recipientId: true, sourceKey: true, message: true } })) cu.set(n.recipientId, [...(cu.get(n.recipientId) ?? []), n]);
      for (const s of rows) {
        const t = s.class?.status === 'Đang mở' && !INACTIVE_STATUSES.includes(s.status) ? truongCoLink(c.schools, khoaOf(s.class.data).truongId) : null;
        let ds = cu.get(s.id) ?? [];
        if (ds.some((x) => truongCuaKey(x.sourceKey ?? '') && truongCuaKey(x.sourceKey ?? '') !== t?.id)) { const bo = await this.thuLai(s.id, t?.id ?? 0); ds = ds.filter((x) => !bo.includes(x.sourceKey ?? '')); }
        if (!t || laHangA(s.licenseClass) || daCoLink(ds, t.id, t.link)) continue;
        const online = (await this.progress.forStudent(s.id))?.items.find((x) => x.row.loai === 'ly_thuyet_online');
        if (!online) { kq.khongCo++; continue; }
        if (online.ok) continue;                                               // đã đủ giờ
        if (!ACTIVE_FOR_TRAINING.includes(s.status)) { if (CHUA_VAO_HOC.includes(s.status)) kq.cho++; continue; }   // chưa vào học: gửi sau khi chuyển "Đang học"
        if (await this.notify.send('hoc_vien', s.id, 'schedule', LMS_TITLE, this.tin(c.lms, t.link, s.cccd), khoaLinkKey(s.id, t.id, lanKe(ds, t.id)))) { if (duoc.has(s.id)) kq.gui++; else kq.tay++; }
      }
    } catch (e: any) { this.log.warn('Không đối chiếu được link học theo khóa: ' + (e?.message ?? e)); }
    return kq;
  }

  /** Thu lại tin gửi theo khóa còn nằm chờ trong "Cần báo Zalo" mà không đúng trường `giu` (0 = mọi trường). Tin đã gửi đi thì giữ nguyên lịch sử. */
  private async thuLai(studentId: number, giu: number): Promise<string[]> {
    const bo: string[] = [], sai = (k: string) => { const t = truongCuaKey(k); return t > 0 && t !== giu; };
    for (const v of await this.prisma.zaloTask.findMany({ where: { studentId, status: 'pending' } })) {
      const items = Array.isArray(v.items) ? (v.items as unknown as QueueItem[]) : [], con = items.filter((x) => !sai(x.key));
      if (con.length === items.length) continue;
      bo.push(...items.filter((x) => sai(x.key)).map((x) => x.key));
      if (con.length) await this.prisma.zaloTask.update({ where: { id: v.id }, data: { items: con as any } });
      else await this.prisma.zaloTask.updateMany({ where: { id: v.id, status: 'pending' }, data: { status: 'skipped', doneBy: 0, doneAt: new Date(), note: 'Học viên đã đổi khóa hoặc khóa đổi trường trước khi gửi link' } });
    }
    if (bo.length) await this.prisma.notification.deleteMany({ where: { recipientRole: 'hoc_vien', recipientId: studentId, sourceKey: { in: bo } } });
    return bo;
  }

  /** Mọi học viên của một khóa (cùng người vừa gỡ ra). */
  async doiChieuKhoa(classId: number, them: number[] = []): Promise<KetQuaLink> {
    return this.doiChieu([...(await this.prisma.student.findMany({ where: { classId }, select: { id: true } })).map((s) => s.id), ...them]);
  }

  /** Câu nhắc khi khóa có học viên nhưng chưa gửi được link; rỗng nếu khóa đã có trường kèm link. */
  async nhacTruong(classId: number): Promise<string> {
    const k = await this.prisma.class.findUnique({ where: { id: classId }, select: { data: true, status: true, _count: { select: { students: true } } } });
    if (!k || k.status !== 'Đang mở' || !k._count.students) return '';
    const id = khoaOf(k.data).truongId, { schools } = await this.cauHinh();
    if (truongCoLink(schools, id)) return '';
    return id ? ' Trường của khóa chưa có link nên học viên chưa được gửi link học online.' : ' Khóa chưa chọn trường nên học viên chưa được gửi link học online.';
  }
}
