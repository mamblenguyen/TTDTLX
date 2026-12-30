import type { ZaloContact } from '@prisma/client';

/** Trạng thái quan tâm Zalo OA của học viên (n8n báo qua API 8). Hàm thuần. */
export const TT_ZALO = ['quan_tam', 'bo', 'chua'] as const;
export type TtZalo = (typeof TT_ZALO)[number];
type Ghi = Pick<ZaloContact, 'following' | 'followedAt' | 'unfollowedAt' | 'followUpdatedAt'>;

/** "10:52 30/12/2026" giờ Việt Nam. */
export const gioVN = (d: Date): string => { const s = new Date(d.getTime() + 7 * 3600e3).toISOString(); return `${s.slice(11, 16)} ${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`; };
export const ngayVN = (d: Date): string => new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 10);

/**
 * Dữ liệu cần lưu khi n8n báo quan tâm / bỏ quan tâm. `followedAt` = lần ĐẦU báo quan tâm; `unfollowedAt` = lúc chuyển sang bỏ quan tâm gần nhất (báo lặp cùng trạng thái không dời giờ).
 * `doi`: trạng thái vừa đổi, hoặc lần đầu được báo (để ghi nhật ký một lần).
 */
export function zaloBaoQuanTam(c: Ghi | null, quanTam: boolean, luc: Date): { doi: boolean; data: { following: boolean; followedAt: Date | null; unfollowedAt: Date | null; followUpdatedAt: Date } } {
  const doi = !c || !c.followUpdatedAt || c.following !== quanTam;
  return { doi, data: { following: quanTam, followedAt: c?.followedAt ?? (quanTam ? luc : null), unfollowedAt: !quanTam && (doi || !c?.unfollowedAt) ? luc : c?.unfollowedAt ?? null, followUpdatedAt: luc } };
}

export interface ZaloOaView { trang_thai: TtZalo; zalo_id: string; quan_tam_oa: boolean | null; quan_tam_luc: string | null; bo_quan_tam_luc: string | null; quan_tam_cap_nhat: string | null }
/** Một học viên có thể gắn nhiều Zalo: đang quan tâm ở một Zalo là "đã quan tâm"; không thì lấy lần báo gần nhất. */
export function zaloOaCua(ds: Pick<ZaloContact, 'userId' | 'following' | 'followedAt' | 'unfollowedAt' | 'followUpdatedAt' | 'id'>[]): ZaloOaView {
  const c = [...ds].sort((a, b) => Number(b.following) - Number(a.following) || (b.followUpdatedAt?.getTime() ?? 0) - (a.followUpdatedAt?.getTime() ?? 0) || b.id - a.id)[0];
  if (!c) return { trang_thai: 'chua', zalo_id: '', quan_tam_oa: null, quan_tam_luc: null, bo_quan_tam_luc: null, quan_tam_cap_nhat: null };
  const iso = (d: Date | null) => d?.toISOString() ?? null;
  return { trang_thai: c.following ? 'quan_tam' : 'bo', zalo_id: c.userId, quan_tam_oa: c.following, quan_tam_luc: iso(c.followedAt), bo_quan_tam_luc: iso(c.unfollowedAt), quan_tam_cap_nhat: iso(c.followUpdatedAt) };
}
