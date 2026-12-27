/**
 * Thông tin rước của học viên văn phòng tỉnh (trang "Chờ xếp rước": rước đi học sân thô / cảm ứng / thi bằng một buổi DAT có sẵn).
 * Chỉ đọc; dùng chung cho API 6 (nhắc buổi học), tóm tắt hồ sơ và tin W1 báo học viên. Giờ đón / giờ về / giờ trả tính như tin gộp gửi thầy:
 * từ giờ học thật của buổi DAT (giờ kết thúc đang lưu − tổng phút rước), các chặng đi trước rồi các chặng về (rideTimeline).
 */
import { PrismaService } from '../prisma/prisma.service';
import { dbToDate, toMinutes } from '../common/time';
import { PickupChieu, PickupKind, chieuOf, lessonEnd, rideTimeline } from '../common/pickup';

export interface PickupRideInfo {
  id: number; studentId: number; kind: PickupKind; sourceId: number;
  /** di = đón lên trung tâm; ve = chở về tỉnh sau buổi học. */
  chieu: PickupChieu;
  /** Yêu cầu tạo sau đợt 2: ma_viec W1 có hậu tố chặng. */
  maMoi: boolean;
  /** Ngày học (buổi sân thô / cảm ứng / thi) và ngày đón (ngày của buổi DAT: chặng đi có thể trước, chặng về có thể sau ngày học). */
  ngayHoc: string; ngayDon: string;
  /** di: giờ đón ở tỉnh; ve: giờ xuất phát ở trung tâm. */
  gioDon: string;
  /** di: giờ về tới trung tâm; ve: ''. */
  gioVe: string;
  /** ve: giờ tới điểm trả; di: ''. */
  gioTra: string;
  diaChi: string; tinh: string; giaoVien: string; sdtGiaoVien: string; xe: string; datSessionId: number;
}
export const pickupCode = (id: number) => `XR-${String(id).padStart(6, '0')}`;
export const parsePickupCode = (v: unknown): number => { const m = /^XR-?(\d{1,9})$/i.exec(String(v ?? '').trim()); return m ? Number(m[1]) : 0; };

/** Các chặng rước của một buổi DAT → giờ từng chặng. */
export function legTimes(ds: { endTime: string; pickups: { id: number; chieu?: string | null; extraMinutes: number; student: { province: string | null } }[] }) {
  const total = ds.pickups.reduce((n, p) => n + p.extraMinutes, 0), end0 = toMinutes(ds.endTime) - total;
  return rideTimeline(end0, ds.pickups.map((p) => ({ id: p.id, chieu: chieuOf(p.chieu), extra: p.extraMinutes, province: p.student.province })));
}

/** Các yêu cầu rước ĐÃ GHÉP vào buổi DAT, lọc theo điều kiện `where` của pickupRequest. */
export async function pickupRideInfos(prisma: PrismaService, where: Record<string, unknown>): Promise<PickupRideInfo[]> {
  const reqs = await prisma.pickupRequest.findMany({ where: { AND: [where, { datSessionId: { not: null } }] }, select: { id: true, datSessionId: true } });   // AND: không để điều kiện datSessionId của nơi gọi bị ghi đè
  const dsIds = [...new Set(reqs.map((r) => r.datSessionId!))], want = new Set(reqs.map((r) => r.id)), out: PickupRideInfo[] = [];
  if (!dsIds.length) return out;
  const sessions = await prisma.session.findMany({ where: { id: { in: dsIds } }, include: { teacher: { select: { fullName: true, phone: true } }, vehicle: { select: { plateNumber: true } }, pickups: { include: { student: { select: { province: true } } }, orderBy: { id: 'asc' } } } });
  for (const ds of sessions) {
    const times = legTimes(ds);
    for (const p of ds.pickups) {
      if (!want.has(p.id)) continue;
      const tm = times.get(p.id)!;
      out.push({ id: p.id, studentId: p.studentId, kind: p.kind as PickupKind, sourceId: p.sourceId, chieu: chieuOf(p.chieu), maMoi: !!p.maMoi, ngayHoc: dbToDate(p.date), ngayDon: dbToDate(ds.date), gioDon: tm.gioDon, gioVe: tm.gioVe, gioTra: tm.gioTra,
        diaChi: p.address ?? '', tinh: p.student.province ?? '', giaoVien: ds.teacher?.fullName ?? '', sdtGiaoVien: ds.teacher?.phone ?? '', xe: ds.vehicle?.plateNumber ?? '', datSessionId: ds.id });
    }
  }
  return out;
}

export interface LessonEnd { ket_thuc: string; ket_thuc_thay: string; phut_ruoc: number }
/** Giờ học thật của các buổi có rước: `ket_thuc` (học viên DAT học tới), `ket_thuc_thay` (thầy, xe bận tới), `phut_ruoc`. Buổi không có rước: không có trong map. */
export async function lessonEndsOf(prisma: PrismaService, sessions: { id: number; startTime: string; endTime: string }[]): Promise<Map<number, LessonEnd>> {
  const out = new Map<number, LessonEnd>();
  const ids = [...new Set(sessions.map((s) => s.id))];
  if (!ids.length) return out;
  const sums = await prisma.pickupRequest.groupBy({ by: ['datSessionId'], where: { datSessionId: { in: ids } }, _sum: { extraMinutes: true } });
  const by = new Map(sums.map((x) => [x.datSessionId!, x._sum.extraMinutes ?? 0]));
  for (const s of sessions) { const n = by.get(s.id) ?? 0; if (n > 0) out.set(s.id, { ket_thuc: lessonEnd(s.startTime, s.endTime, n), ket_thuc_thay: s.endTime, phut_ruoc: n }); }
  return out;
}
/** Thêm `ket_thuc_thay`, `phut_ruoc` và sửa `ket_thuc` = giờ học thật cho một dòng buổi trả học viên / n8n. */
export function withLessonEnd<T extends Record<string, any>>(row: T, le: LessonEnd | undefined, key = 'ket_thuc'): T {
  return le ? { ...row, [key]: le.ket_thuc, ket_thuc_thay: le.ket_thuc_thay, phut_ruoc: le.phut_ruoc } : row;
}

/**
 * Trường `ruoc` (chặng đi) / `ruoc_ve` (chặng về) gửi n8n cho một lượt rước tỉnh.
 * `chieu`: `di` (đón lên trung tâm) hoặc `ve` (chở về tỉnh sau buổi học; `diem_don` là điểm trả).
 * `don_truoc_ngay`: chặng đi có ngày đón (ngày buổi DAT) khác ngày học → học viên lên trước. `ve_sau_ngay`: chặng về chở về vào ngày hôm sau.
 * `gio_don`: di = giờ đón ở tỉnh, ve = giờ xuất phát ở trung tâm. `gio_ve`: chỉ chặng đi. `gio_tra`: chỉ chặng về.
 */
export const pickupRuocOut = (x: PickupRideInfo) => ({
  kieu: 'xep_ruoc_tinh', chieu: x.chieu, don_truoc_ngay: x.chieu === 'di' && x.ngayDon !== x.ngayHoc, ...(x.chieu === 've' ? { ve_sau_ngay: x.ngayDon !== x.ngayHoc } : {}),
  gio_tra: x.chieu === 've' ? x.gioTra || null : null, ma_ghep: pickupCode(x.id), ngay_don: x.ngayDon, gio_don: x.gioDon, gio_ve: x.chieu === 've' ? null : x.gioVe,
  diem_don: { ten: x.diaChi, tinh: x.tinh, dia_chi: x.diaChi, lat: null, lng: null }, giao_vien: x.giaoVien, sdt_giao_vien: x.sdtGiaoVien, xe: x.xe,
});
/** Dòng thêm vào tin nhắc: "Đón lúc … ngày … tại …. Thầy …: …" (chặng về: "Chở về: xuất phát … , tới … khoảng …"). */
export const pickupLine = (x: PickupRideInfo) => x.chieu === 've'
  ? `Chở về: xuất phát ở trung tâm lúc ${x.gioDon}${x.ngayDon !== x.ngayHoc ? ` ngày ${x.ngayDon.split('-').reverse().join('/')}` : ''}${x.gioTra ? `, tới ${x.diaChi || 'điểm trả đã hẹn'} khoảng ${x.gioTra}` : ''}${x.giaoVien ? `. Thầy ${x.giaoVien}${x.sdtGiaoVien ? ': ' + x.sdtGiaoVien : ''}` : ''}`
  : `Đón lúc ${x.gioDon} ngày ${x.ngayDon.split('-').reverse().join('/')} tại ${x.diaChi || 'điểm đón đã hẹn'}${x.giaoVien ? `. Thầy ${x.giaoVien}${x.sdtGiaoVien ? ': ' + x.sdtGiaoVien : ''}` : ''}`;

/** Ảnh chụp chuyến lúc ghép (cột `ride`): so với hiện tại để phát hiện buổi DAT bị hủy / dời / đổi thầy, xe, và để báo hủy khi buổi DAT đã bị xóa. */
export interface RideSnap { dsId: number; date: string; start: string; teacherId: number | null; vehicleId: number | null; info: PickupRideInfo }
export const snapOf = (ds: { id: number; date: Date; startTime: string; teacherId: number | null; vehicleId: number | null }, info: PickupRideInfo): RideSnap => ({ dsId: ds.id, date: dbToDate(ds.date), start: ds.startTime, teacherId: ds.teacherId, vehicleId: ds.vehicleId, info });
