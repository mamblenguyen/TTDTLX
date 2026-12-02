import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from './settings.service';
import { withoutBranchFilter } from './request-context';

const MARKER = 'migration_san_tho_row_v1';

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

  async onApplicationBootstrap() { await this.run().catch((e) => this.log.warn('Bỏ qua: ' + (e?.message ?? e))); }

  async run(): Promise<{ courses: number; students: number } | null> {
    if (await this.settings.get(MARKER)) return null;
    return withoutBranchFilter(async () => {
      let courses = 0, students = 0;
      for (const c of await this.prisma.course.findMany({ select: { id: true, curriculum: true } })) {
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
