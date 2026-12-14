/** Việc nhắn cho n8n (API 1): quy tắc chọn việc cho từng học viên. Hàm thuần, không đụng CSDL. */
export const N8N_RULES = {
  /** Nhắc lại sau bao nhiêu ngày kể từ lần gửi thành công gần nhất. */
  remindEveryDays: 3,
  /** Mời sân thô: sau buổi lý thuyết đầu bao nhiêu ngày. */
  sanThoAfterTheoryDays: 7,
  /** Hỏi treo giờ: sau khi đủ sân thô bao nhiêu ngày. */
  treoGioAfterSanThoDays: 15,
  /** Mỗi loại tin nhắc tối đa bấy nhiêu lần (tránh nhắn mãi một người). */
  maxReminders: 5,
  /** Cảnh báo giấy tờ sắp hết hạn trong bấy nhiêu ngày. */
  docWarnDays: 30,
};

export const STUDENT_JOB_KINDS = ['moi_ly_thuyet', 'moi_san_tho', 'hoi_treo_gio'] as const;
export const JOB_KINDS = [...STUDENT_JOB_KINDS, 'het_han_giay_to'] as const;
export type StudentJobKind = (typeof STUDENT_JOB_KINDS)[number];

export interface StudentFacts {
  /** Đã đặt học phí và đóng đủ khoản lần 1. */
  paidFirst: boolean;
  /** Hạng có học lý thuyết theo lịch cố định và lịch này đang bật. */
  theoryEligible: boolean;
  hasTheory: boolean;
  /** Đã chọn hình thức nhưng đang chờ văn phòng duyệt. */
  hasChoice: boolean;
  theoryStart: string | null;
  sanTho: { open: boolean; daHoc: number; daXep: number; can: number } | null;
  sanThoDone: boolean;
  sanThoDoneDate: string | null;
  /** null = chương trình không có mục lý thuyết online (treo giờ). */
  treoGioDone: boolean | null;
}
export type JobHistory = Partial<Record<StudentJobKind, { count: number; lastOk: string }>>;

export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);

function due(h: JobHistory, kind: StudentJobKind, today: string): number {
  const x = h[kind], count = x?.count ?? 0;
  if (count >= N8N_RULES.maxReminders) return 0;
  if (count > 0 && x && daysBetween(x.lastOk, today) < N8N_RULES.remindEveryDays) return 0;
  return count + 1;
}

/** Việc nhắn học viên hôm nay (tối đa một việc, ưu tiên theo thứ tự lý thuyết → sân thô → treo giờ). */
export function pickStudentJob(f: StudentFacts, today: string, h: JobHistory): { loai: StudentJobKind; lan: number } | null {
  if (f.theoryEligible && f.paidFirst && !f.hasTheory && !f.hasChoice) {
    const lan = due(h, 'moi_ly_thuyet', today); if (lan) return { loai: 'moi_ly_thuyet', lan };
  }
  if (f.hasTheory && f.theoryStart && daysBetween(f.theoryStart, today) >= N8N_RULES.sanThoAfterTheoryDays && f.sanTho && f.sanTho.open && f.sanTho.daHoc + f.sanTho.daXep < f.sanTho.can) {
    const lan = due(h, 'moi_san_tho', today); if (lan) return { loai: 'moi_san_tho', lan };
  }
  if (f.sanThoDone && f.sanThoDoneDate && f.treoGioDone === false && daysBetween(f.sanThoDoneDate, today) >= N8N_RULES.treoGioAfterSanThoDays) {
    const lan = due(h, 'hoi_treo_gio', today); if (lan) return { loai: 'hoi_treo_gio', lan };
  }
  return null;
}
