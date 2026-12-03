/** Giáo viên: giấy tờ và tiêu chuẩn theo NĐ 94/2026 – port legal_document_list('teacher'), legal_teacher_items, legal_license_covers (legal-rules.php). */
import { isDate } from './time';
import { HANG_OPTIONS } from './legal-student';

const COVERS: Record<string, string[]> = {
  A1: ['A1'], A: ['A1', 'A'], B1: ['B1'], B: ['B'], C1: ['B', 'C1'], C: ['B', 'C1', 'C'], D1: ['B', 'C1', 'C', 'D1'], D2: ['B', 'C1', 'C', 'D1', 'D2'], D: ['B', 'C1', 'C', 'D1', 'D2', 'D'],
  BE: ['BE'], C1E: ['BE', 'C1E'], CE: ['BE', 'C1E', 'CE'], D1E: ['BE', 'C1E', 'CE', 'D1E'], D2E: ['BE', 'C1E', 'CE', 'D1E', 'D2E'], DE: ['BE', 'C1E', 'CE', 'D1E', 'D2E', 'DE'],
};
/** Các hạng được phép dạy với GPLX đang có. */
export function licenseCovers(have: unknown): string[] {
  const out: string[] = [];
  for (const code of String(have ?? '').toUpperCase().split(/[,;\s]+/u).filter(Boolean)) out.push(...(COVERS[code] ?? [code]));
  return [...new Set(out)];
}

export interface TeacherMeta { loai_giao_vien?: string; trinh_do?: string; chuyen_nganh?: string; su_pham?: string; chuyen_mon?: string; hang_gplx?: string; license_expiry?: string; gp_day_so?: string; gp_day_han?: string }

/** Danh sách giấy tờ của hồ sơ giáo viên. */
export function teacherDocumentList(m: TeacherMeta) {
  const kind = String(m.loai_giao_vien ?? ''), practice = ['Thực hành', 'Cả hai'].includes(kind), teacher = kind !== '';
  return ([['CCCD', false, 'Bản sao lưu hồ sơ nhân sự.'], ['Bằng tốt nghiệp chuyên môn', teacher, 'Trung cấp trở lên.'], ['Chứng chỉ nghiệp vụ sư phạm', teacher, ''], ['GPLX', practice, 'Hạng tương ứng hoặc cao hơn hạng dạy.'], ['Giấy chứng nhận tập huấn', practice, 'Giấy chứng nhận giáo viên dạy thực hành.']] as [string, boolean, string][])
    .map(([type, required, note]) => ({ type, label: type, group: 'gv', required, note }));
}

/** Bảng tiêu chuẩn giáo viên (không chặn xếp lịch, chỉ để rà soát). */
export function teacherItems(m: TeacherMeta, today: string): { label: string; ok: boolean; note: string }[] {
  const type = String(m.loai_giao_vien ?? '');
  if (!type) return [];
  const practice = ['Thực hành', 'Cả hai'].includes(type), theory = ['Lý thuyết', 'Cả hai'].includes(type);
  const levels = ['Trung cấp', 'Cao đẳng', 'Đại học', 'Thạc sĩ', 'Tiến sĩ'];
  const items: { label: string; ok: boolean; note: string }[] = [];
  items.push({ label: 'Bằng tốt nghiệp trung cấp trở lên', ok: levels.includes(String(m.trinh_do ?? '')), note: theory ? 'Giáo viên lý thuyết: chuyên ngành luật, công nghệ ô tô hoặc ngành có nội dung luật/ô tô từ 30% trở lên.' : 'Tiêu chuẩn chung giáo viên dạy lái xe.' });
  if (theory) items.push({ label: 'Chuyên ngành phù hợp (luật / ô tô)', ok: String(m.chuyen_nganh ?? '').trim() !== '', note: 'Ghi chuyên ngành trên bằng tốt nghiệp.' });
  items.push({ label: 'Văn bằng / chứng chỉ nghiệp vụ sư phạm', ok: String(m.su_pham ?? '').trim() !== '', note: 'Cử nhân sư phạm/sư phạm kỹ thuật, trung cấp sư phạm hoặc chứng chỉ nghiệp vụ sư phạm.' });
  if (practice) {
    if (/^(TẤT|TOÀN|ALL)/i.test(String(m.chuyen_mon ?? '').trim())) { items.push({ label: 'GPLX cùng hạng hoặc cao hơn hạng dạy', ok: String(m.hang_gplx ?? '') !== '', note: 'Giáo viên dạy tất cả hạng.' }); items.push({ label: 'GPLX còn hạn', ok: isDate(String(m.license_expiry ?? '')) && String(m.license_expiry) >= today, note: 'Nhập số và hạn GPLX ở mục Hồ sơ công tác.' }); const ge0 = String(m.gp_day_han ?? ''); items.push({ label: 'Đã tập huấn nghiệp vụ dạy thực hành / giấy chứng nhận giáo viên dạy thực hành', ok: !!m.gp_day_so && isDate(ge0) && ge0 >= today, note: 'Số giấy chứng nhận và hạn sử dụng.' }); return items; }
    const teach = String(m.chuyen_mon ?? '').toUpperCase().split(/[,;\s]+/u).filter((c) => HANG_OPTIONS.includes(c));
    const covered = licenseCovers(m.hang_gplx), missing = teach.filter((c) => !covered.includes(c));
    const have = String(m.hang_gplx ?? '');
    items.push({ label: 'GPLX cùng hạng hoặc cao hơn hạng dạy', ok: teach.length > 0 && !missing.length && have !== '', note: teach.length ? (missing.length ? `GPLX hạng ${have || '—'} chưa bao gồm: ${missing.join(', ')}.` : `Dạy ${teach.join(', ')} với GPLX hạng ${have}.`) : 'Khai báo hạng được dạy trong ô Chuyên môn (VD: B,C1).' });
    const le = String(m.license_expiry ?? ''), ge = String(m.gp_day_han ?? '');
    items.push({ label: 'GPLX còn hạn', ok: isDate(le) && le >= today, note: 'Nhập số và hạn GPLX ở mục Hồ sơ công tác.' });
    items.push({ label: 'Đã tập huấn nghiệp vụ dạy thực hành / giấy chứng nhận giáo viên dạy thực hành', ok: !!m.gp_day_so && isDate(ge) && ge >= today, note: 'Số giấy chứng nhận và hạn sử dụng.' });
  }
  return items;
}
