/**
 * Thông tin rước của học viên văn phòng tỉnh (trang "Chờ xếp rước": rước đi học sân thô / cảm ứng / thi bằng một buổi DAT có sẵn).
 * Chỉ đọc; dùng chung cho API 6 (nhắc buổi học), tóm tắt hồ sơ và tin W1 báo học viên. Giờ đón / giờ về tính như tin gộp gửi thầy:
 * từ giờ kết thúc gốc của buổi DAT, cộng dần thời gian rước theo thứ tự ghép.
 */
import { PrismaService } from '../prisma/prisma.service';
import { dbToDate, toMinutes } from '../common/time';
import { PickupKind, pickupTiming } from '../common/pickup';

export interface PickupRideInfo {
  id: number; studentId: number; kind: PickupKind; sourceId: number;
  /** Ngày học (buổi sân thô / cảm ứng / thi) và ngày đón (ngày của buổi DAT, có thể trước ngày học). */
  ngayHoc: string; ngayDon: string; gioDon: string; gioVe: string;
  diaChi: string; tinh: string; giaoVien: string; sdtGiaoVien: string; xe: string; datSessionId: number;
}
const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const pickupCode = (id: number) => `XR-${String(id).padStart(6, '0')}`;

/** Các yêu cầu rước ĐÃ GHÉP vào buổi DAT, lọc theo điều kiện `where` của pickupRequest. */
export async function pickupRideInfos(prisma: PrismaService, where: Record<string, unknown>): Promise<PickupRideInfo[]> {
  const reqs = await prisma.pickupRequest.findMany({ where: { ...where, datSessionId: { not: null } }, select: { id: true, datSessionId: true } });
  const dsIds = [...new Set(reqs.map((r) => r.datSessionId!))], want = new Set(reqs.map((r) => r.id)), out: PickupRideInfo[] = [];
  if (!dsIds.length) return out;
  const sessions = await prisma.session.findMany({ where: { id: { in: dsIds } }, include: { teacher: { select: { fullName: true, phone: true } }, vehicle: { select: { plateNumber: true } }, pickups: { include: { student: { select: { province: true } } }, orderBy: { id: 'asc' } } } });
  for (const ds of sessions) {
    let t = toMinutes(ds.endTime) - ds.pickups.reduce((n, p) => n + p.extraMinutes, 0);
    for (const p of ds.pickups) {
      t += p.extraMinutes;
      if (!want.has(p.id)) continue;
      const tm = pickupTiming(hm(t), p.student.province, null);
      out.push({ id: p.id, studentId: p.studentId, kind: p.kind as PickupKind, sourceId: p.sourceId, ngayHoc: dbToDate(p.date), ngayDon: dbToDate(ds.date), gioDon: tm.pickupAt, gioVe: tm.arriveAt,
        diaChi: p.address ?? '', tinh: p.student.province ?? '', giaoVien: ds.teacher?.fullName ?? '', sdtGiaoVien: ds.teacher?.phone ?? '', xe: ds.vehicle?.plateNumber ?? '', datSessionId: ds.id });
    }
  }
  return out;
}

/** Trường `ruoc` gửi n8n cho một lượt rước tỉnh. */
/**
 * `chieu`: hiện chỉ có chặng `di` (đón lên trung tâm); chặng `ve` (chở về tỉnh) làm ở đợt sau.
 * `don_truoc_ngay`: ngày đón (ngày buổi DAT) khác ngày học → học viên lên trước. `gio_tra`: giờ tới điểm trả, chỉ có ở chặng `ve`.
 */
export const pickupRuocOut = (x: PickupRideInfo) => ({
  kieu: 'xep_ruoc_tinh', chieu: 'di' as const, don_truoc_ngay: x.ngayDon !== x.ngayHoc, gio_tra: null, ma_ghep: pickupCode(x.id), ngay_don: x.ngayDon, gio_don: x.gioDon, gio_ve: x.gioVe,
  diem_don: { ten: x.diaChi, tinh: x.tinh, dia_chi: x.diaChi, lat: null, lng: null }, giao_vien: x.giaoVien, sdt_giao_vien: x.sdtGiaoVien, xe: x.xe,
});
/** Dòng thêm vào tin nhắc: "Đón lúc … ngày … tại …. Thầy …: …". */
export const pickupLine = (x: PickupRideInfo) => `Đón lúc ${x.gioDon} ngày ${x.ngayDon.split('-').reverse().join('/')} tại ${x.diaChi || 'điểm đón đã hẹn'}${x.giaoVien ? `. Thầy ${x.giaoVien}${x.sdtGiaoVien ? ': ' + x.sdtGiaoVien : ''}` : ''}`;
