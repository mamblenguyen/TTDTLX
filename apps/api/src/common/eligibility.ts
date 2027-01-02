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
export function profileReady(m: { foreign: boolean; cu_tru_so?: string; cccd?: string; hasPhoto: boolean; gks_so?: string; gks_han?: string; /** đã tick nhận bản giấy / có scan hợp lệ */ identityTick?: boolean; gksTick?: boolean; /** nhân viên đã bấm "Đủ giấy tờ" */ docsComplete?: boolean }, isDate: (s: string) => boolean, today: string): boolean {
  // Tick "đã nhận bản giấy" (hoặc "Đủ giấy tờ") thay cho việc nhập số CCCD, số và hạn giấy khám. Nếu CÓ nhập hạn giấy khám mà đã hết hạn thì vẫn không đạt.
  const identity = (m.foreign ? String(m.cu_tru_so ?? '').trim() !== '' : !!m.cccd) || !!m.identityTick || !!m.docsComplete;
  const han = String(m.gks_han ?? ''), expired = isDate(han) && han < today;
  const gks = (!!m.gks_so && isDate(han) && han >= today) || ((!!m.gksTick || !!m.docsComplete) && !expired);
  return identity && (m.hasPhoto || !!m.docsComplete) && gks;
}

export function curriculumReasons(items: ProgressItem[], hasRows: boolean): string[] {
  if (!hasRows) return ['Khóa học chưa cấu hình nội dung học.'];
  return items.filter((p) => p.row.bat_buoc && !p.ok).map((p) => `Chưa hoàn thành nội dung học: ${p.row.ten} (${viNumber(p.value)}/${viNumber(Number(p.row.so_luong))} ${UNITS[p.row.don_vi] ?? p.row.don_vi})`);
}

/** Các nội dung học BẮT BUỘC kèm số đã học so với số cần (để hiển thị cho người quản lý). */
export function curriculumChecks(items: ProgressItem[]): { name: string; ok: boolean; text: string }[] {
  return items.filter((p) => p.row.bat_buoc).map((p) => ({ name: p.row.ten, ok: !!p.ok, text: `${viNumber(p.value)}/${viNumber(Number(p.row.so_luong))} ${UNITS[p.row.don_vi] ?? p.row.don_vi}` }));
}

export function eligibility(i: { classId: number; profileOk: boolean; status: string; legalBlocking: string[]; curriculum: string[] }) {
  const reasons: string[] = [];
  if (!i.profileOk) reasons.push('Thiếu giấy tờ hoặc giấy khám sức khỏe thiếu hạn/hết hạn');
  if (['Bảo lưu', 'Nghỉ', 'Lưu trữ'].includes(i.status)) reasons.push('Hồ sơ đang tạm ngừng/lưu trữ');
  reasons.push(...i.legalBlocking, ...i.curriculum);
  return { ready: reasons.length === 0, reasons };
}

/** curriculum_amount: "5–8 buổi · 2 giờ". */
export function curriculumAmount(row: { so_luong: number; toi_da?: number; don_vi: string; gio_kem?: number; loai?: string; bat_buoc?: boolean }): string {
  if (row.loai === 'san_tho' && row.bat_buoc && row.toi_da) return `${viNumber(Number(row.so_luong))} ${UNITS[row.don_vi] ?? row.don_vi} bắt buộc, tối đa ${viNumber(Number(row.toi_da))}`;
  let t = viNumber(Number(row.so_luong)) + (row.toi_da ? '–' + viNumber(Number(row.toi_da)) : '') + ' ' + (UNITS[row.don_vi] ?? row.don_vi);
  if (row.gio_kem) t += ' · ' + viNumber(Number(row.gio_kem)) + ' giờ';
  return t;
}
/** Một dòng của thẻ "Nội dung học" ở trang chi tiết học viên. */
export function curriculumLine(p: ProgressItem) {
  const row = p.row;
  const learned = p.tracked ? viNumber(p.value) + ' ' + (UNITS[row.don_vi] ?? row.don_vi) + (row.gio_kem ? ' · ' + viNumber(p.hours) + ' giờ' : '') : 'Theo dõi trên hệ thống học online';
  const badge: [string, string] = !p.tracked ? ['gray', 'Ngoài lịch'] : p.ok ? ['green', 'Đủ'] : row.bat_buoc ? ['red', 'Chưa đủ'] : ['gray', 'Không bắt buộc'];
  return { name: row.ten, required: !!row.bat_buoc, note: row.ghi_chu ?? '', amount: curriculumAmount(row), learned, badge };
}
/** flow_online_post: chuẩn hóa số giờ học online. */
export function parseOnlineHours(raw: string): { ok: true; hours: number } | { ok: false; error: string } {
  const v = String(raw ?? '').trim();
  if (v === '' || v.length > 10) return { ok: false, error: 'Vui lòng kiểm tra online_hours.' };
  if (!/^[0-9]{1,4}(?:[.,][0-9]{1,2})?$/.test(v)) return { ok: false, error: 'Số giờ online không hợp lệ.' };
  const h = Number(v.replace(',', '.'));
  return h <= 1000 ? { ok: true, hours: h } : { ok: false, error: 'Số giờ online quá lớn.' };
}
