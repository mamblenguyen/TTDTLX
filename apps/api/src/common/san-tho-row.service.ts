import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from './settings.service';
import { withoutBranchFilter } from './request-context';

const MARKER = 'migration_san_tho_row_v1';
const MARKER_FIX = 'migration_san_tho_row_fix_v2';
/** Sân thô chỉ có ở chương trình B, B1, C1 (mẫu chuẩn). A1/A và các hạng nâng không học sân thô. */
export const SAN_THO_LICENSES = ['B', 'B1', 'C1'];
export const hasSanThoProgram = (license?: string | null) => SAN_THO_LICENSES.includes(String(license ?? '').trim().toUpperCase());
/** Bỏ dòng sân thô do hệ thống tự thêm (đúng tên mẫu, tự chọn) khỏi danh sách. */
export function withoutAutoSanTho<T extends { loai?: string; ten?: string; bat_buoc?: unknown }>(rows: T[]): { rows: T[]; removed: boolean } {
  const out = rows.filter((x) => !(x?.loai === 'san_tho' && x?.ten === 'Sân thô (làm quen)' && !x?.bat_buoc));
  return { rows: out, removed: out.length !== rows.length };
}

/** Một dòng "Sân thô (làm quen)" tự chọn, 4–6 buổi, giống mẫu chương trình chuẩn. */
export const sanThoRow = () => ({ id: 'nd_' + Math.random().toString(36).slice(2, 10), ten: 'Sân thô (làm quen)', loai: 'san_tho', don_vi: 'buoi', toi_da: 6, ghi_chu: 'Tự chọn: làm quen xe trên sân trước khi học sa hình/đường trường. 4–6 buổi, mỗi buổi 1–1,5 giờ, 2–3 học viên.', gio_kem: 0, bat_buoc: false, so_luong: 4, ap_dung_tu: [] as string[] });

/** Thêm dòng sân thô vào danh sách; đặt ngay trước sa hình. Giữ nguyên nếu đã có. */
export function withSanTho<T extends { loai?: string }>(rows: T[]): { rows: T[]; added: boolean } {
  if (rows.some((r) => r?.loai === 'san_tho')) return { rows, added: false };
  const i = rows.findIndex((r) => r?.loai === 'sa_hinh'), out = [...rows];
  out.splice(i < 0 ? out.length : i, 0, sanThoRow() as unknown as T);
  return { rows: out, added: true };
}

/**
 * Chạy MỘT LẦN khi API khởi động (có dấu đánh dấu trong data_versions): khóa học và hồ sơ học viên cũ chưa có nội dung sân thô
 * thì thêm vào. Sân thô là tự chọn, không tính vào điều kiện thi nên không đổi tiến độ bắt buộc của ai. Nếu sau đó quản trị
 * xóa dòng này khỏi khóa thì hệ thống không tự thêm lại.
 */
@Injectable()
export class SanThoRowService implements OnApplicationBootstrap {
  private log = new Logger('SanThoRow');
  constructor(private prisma: PrismaService, private settings: SettingsService) {}

  async onApplicationBootstrap() {
    await this.run().catch((e) => this.log.warn('Bỏ qua: ' + (e?.message ?? e)));
    await this.fix().catch((e) => this.log.warn('Bỏ qua sửa: ' + (e?.message ?? e)));
  }

  /** Sửa lỗi bản v1: gỡ sân thô khỏi khóa/hồ sơ không thuộc B, B1, C1 (vd A1, A). Chạy một lần. */
  async fix(): Promise<{ courses: number; students: number } | null> {
    if (await this.settings.get(MARKER_FIX)) return null;
    return withoutBranchFilter(async () => {
      let courses = 0, students = 0; const lic = new Map<number, string>();
      for (const c of await this.prisma.course.findMany({ select: { id: true, curriculum: true, licenseClass: true } })) {
        lic.set(c.id, c.licenseClass);
        if (hasSanThoProgram(c.licenseClass) || !Array.isArray(c.curriculum)) continue;
        const r = withoutAutoSanTho(c.curriculum as any[]); if (!r.removed) continue;
        await this.prisma.course.update({ where: { id: c.id }, data: { curriculum: r.rows as any } }); courses++;
      }
      for (const s of await this.prisma.student.findMany({ where: { curriculumSnapshot: { not: null as any } }, select: { id: true, curriculumSnapshot: true, courseId: true } })) {
        const snap = s.curriculumSnapshot as { rows?: any[]; courseId?: number } | null;
        const cid = s.courseId ?? snap?.courseId ?? 0;
        if (!snap?.rows?.length || !lic.has(cid) || hasSanThoProgram(lic.get(cid))) continue;
        const r = withoutAutoSanTho(snap.rows); if (!r.removed) continue;
        await this.prisma.student.update({ where: { id: s.id }, data: { curriculumSnapshot: { ...snap, rows: r.rows } as any } }); students++;
      }
      await this.settings.set(null, MARKER_FIX, { at: new Date().toISOString(), courses, students });
      this.log.log(`Đã gỡ sân thô khỏi hạng không học: ${courses} khóa học, ${students} hồ sơ học viên.`);
      return { courses, students };
    });
  }

  async run(): Promise<{ courses: number; students: number } | null> {
    if (await this.settings.get(MARKER)) return null;
    return withoutBranchFilter(async () => {
      let courses = 0, students = 0;
      for (const c of await this.prisma.course.findMany({ select: { id: true, curriculum: true, licenseClass: true } })) {
        if (!hasSanThoProgram(c.licenseClass)) continue;
        const rows = Array.isArray(c.curriculum) ? (c.curriculum as any[]) : [];
        if (!rows.length) continue;   // khóa chưa có chương trình thì để dùng mẫu chuẩn (đã có sân thô)
        const r = withSanTho(rows); if (!r.added) continue;
        await this.prisma.course.update({ where: { id: c.id }, data: { curriculum: r.rows as any } }); courses++;
      }
      for (const s of await this.prisma.student.findMany({ where: { curriculumSnapshot: { not: null as any } }, select: { id: true, curriculumSnapshot: true } })) {
        const snap = s.curriculumSnapshot as { rows?: any[] } | null;
        if (!snap?.rows?.length) continue;
        const r = withSanTho(snap.rows); if (!r.added) continue;
        await this.prisma.student.update({ where: { id: s.id }, data: { curriculumSnapshot: { ...snap, rows: r.rows } as any } }); students++;
      }
      await this.settings.set(null, MARKER, { at: new Date().toISOString(), courses, students });
      this.log.log(`Đã thêm sân thô: ${courses} khóa học, ${students} hồ sơ học viên.`);
      return { courses, students };
    });
  }
}
