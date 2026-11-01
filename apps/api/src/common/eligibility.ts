/** Điều kiện chuyển "Chờ thi" – port của daotaolaixe_qldt_eligibility (workflow.php) + flow_reasons (training-flow.php). */
import type { ProgressItem } from './progress';

const UNITS: Record<string, string> = { buoi: 'buổi', gio: 'giờ', km: 'km', ngay: 'ngày' };
/** number_format($v, 2, ',', '.') rồi bỏ số 0 và dấu phẩy thừa. */
export function viNumber(v: number): string {
  const s = (Math.round((Number(v) || 0) * 100) / 100).toFixed(2).replace('.', ',');
  const [i, f] = s.split(',');
  const int = i.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (int + ',' + f).replace(/0+$/, '').replace(/,$/, '');
}

/** profile_ready: giấy tờ tối thiểu để dự sát hạch. */
export function profileReady(m: { foreign: boolean; cu_tru_so?: string; cccd?: string; hasPhoto: boolean; gks_so?: string; gks_han?: string }, isDate: (s: string) => boolean, today: string): boolean {
  const identity = m.foreign ? String(m.cu_tru_so ?? '').trim() !== '' : !!m.cccd;
  return identity && m.hasPhoto && !!m.gks_so && isDate(String(m.gks_han ?? '')) && String(m.gks_han) >= today;
}

export function curriculumReasons(items: ProgressItem[], hasRows: boolean): string[] {
  if (!hasRows) return ['Khóa học của lớp chưa cấu hình nội dung học.'];
  return items.filter((p) => p.row.bat_buoc && !p.ok).map((p) => `Chưa hoàn thành nội dung học: ${p.row.ten} (${viNumber(p.value)}/${viNumber(Number(p.row.so_luong))} ${UNITS[p.row.don_vi] ?? p.row.don_vi})`);
}

export function eligibility(i: { classId: number; profileOk: boolean; status: string; legalBlocking: string[]; curriculum: string[] }) {
  const reasons: string[] = [];
  if (!i.classId) reasons.push('Chưa xếp lớp');
  if (!i.profileOk) reasons.push('Thiếu giấy tờ hoặc giấy khám sức khỏe thiếu hạn/hết hạn');
  if (['Bảo lưu', 'Nghỉ', 'Lưu trữ'].includes(i.status)) reasons.push('Hồ sơ đang tạm ngừng/lưu trữ');
  reasons.push(...i.legalBlocking, ...i.curriculum);
  return { ready: reasons.length === 0, reasons };
}
