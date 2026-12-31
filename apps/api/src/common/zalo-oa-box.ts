/** Khung "Quan tâm Zalo OA" ở cuối các trang học viên mở từ link (chọn lịch sân thô / sa hình / DAT, xác nhận lý thuyết). */
export const NOTIFY_SETTINGS_KEY = 'dtlx_qldt_notify_settings';
export const DEFAULT_ZALO_OA_URL = 'https://zalo.me/3330060893425270376';

/** Chỉ nhận link Zalo (https://zalo.me/… hoặc https://oa.zalo.me/…); rỗng = tắt khung. */
export const cleanZaloOaUrl = (v: unknown): string => {
  const s = String(v ?? '').trim().slice(0, 200);
  return /^https:\/\/(oa\.)?zalo\.me\/[A-Za-z0-9_./?=&-]+$/.test(s) ? s : '';
};

type SettingsGet = { get: <T>(key: string, fallback?: T | null) => Promise<T | null> };
/** Link Zalo OA của trung tâm (ô "Link quan tâm Zalo OA" trong Cài đặt), không phụ thuộc học viên đã quan tâm hay chưa; null = trung tâm để trống. Trang đăng ký xong dùng link này để tự quay về Zalo. */
export async function zaloOaUrl(settings: SettingsGet): Promise<string | null> {
  const ns: Record<string, unknown> = (await settings.get<Record<string, unknown>>(NOTIFY_SETTINGS_KEY, {})) ?? {};
  return cleanZaloOaUrl(ns.contact_zalo_oa === undefined ? DEFAULT_ZALO_OA_URL : ns.contact_zalo_oa) || null;
}

/**
 * Link quan tâm OA cần hiện cho học viên, hoặc null khi không cần: học viên đã gắn Zalo và đang quan tâm OA,
 * hoặc trung tâm để trống ô "Link quan tâm Zalo OA" trong Cài đặt.
 */
export async function zaloOaFollowUrl(
  prisma: { zaloContact: { findFirst: (a: any) => Promise<{ following: boolean } | null> } },
  settings: SettingsGet,
  studentId: number,
): Promise<string | null> {
  const url = await zaloOaUrl(settings);
  if (!url) return null;
  const z = await prisma.zaloContact.findFirst({ where: { studentId, following: true }, select: { following: true } });
  return z ? null : url;
}
