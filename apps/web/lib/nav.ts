import { SCHEDULER_PAGES, STAFF_NAV, STUDENT_NAV, TAB_GROUPS, isHiddenPage } from './menu-data.ts';
import type { Tab, TabPage } from './menu-data.ts';
import { adminUrl } from './urls.ts';
import { canAccessModule, isAdmin, isOffice, isScheduler, isStudent, isSuperAdmin, needsModule } from './permissions.ts';
import type { Me } from '@/types/auth';

/** Điều hướng chính: tính theo vai trò và quyền của người dùng (logic thuần để kiểm thử). */
export interface NavLink { label: string; desc: string; href: string; hub?: string; /** các trang làm mục này sáng lên */ slugs: string[] }
export interface NavGroupView { id?: string; label?: string; desc?: string; items: NavLink[] }

/** Các tab (đã lọc theo quyền) của một nhóm trang. */
export function tabsOf(me: Me | null, groupId: string): Tab[] {
  const groups = TAB_GROUPS[groupId];
  if (!groups || isStudent(me)) return [];
  const out: Tab[] = [];
  for (const tab of groups) {
    const pages = tab.pages.filter((p) => {
      if (p.office && !isOffice(me)) return false;
      if (p.adminOnly && !isAdmin(me)) return false;
      if (p.superOnly && !isSuperAdmin(me)) return false;
      if (p.notScheduler && isScheduler(me)) return false;
      if (isScheduler(me) && !SCHEDULER_PAGES.includes(p.slug)) return false;
      if (isHiddenPage(p.slug)) return false;
      if (p.module && !canAccessModule(me, isScheduler(me) ? p.slug : p.perm ?? p.slug)) return false;
      return true;
    });
    if (pages.length) out.push({ ...tab, pages });
  }
  // Quản trị theo dõi chứ không trực tiếp xếp lịch: tab Chờ xếp để cuối, mở ra Học viên trước
  if (groupId === 'hoc-vien' && isAdmin(me)) out.sort((a, b) => Number(a.label === 'Chờ xếp') - Number(b.label === 'Chờ xếp'));
  // Quản trị vào mục Lịch học là mở thẳng Lịch tuần (Sắp lịch vẫn mở Lịch tổng).
  if (groupId === 'lich' && isAdmin(me)) for (const t of out) t.pages = [...t.pages.filter((p) => p.slug === 'lich-ca-nhan'), ...t.pages.filter((p) => p.slug !== 'lich-ca-nhan')];
  return out;
}
const tabPages = (me: Me | null, groupId: string): TabPage[] => tabsOf(me, groupId).flatMap((t) => t.pages);

export function tabGroupOf(slug: string): string {
  for (const [gid, tabs] of Object.entries(TAB_GROUPS)) if (tabs.some((t) => t.pages.some((p) => p.slug === slug))) return gid;
  return '';
}

export function buildNav(me: Me | null): NavGroupView[] {
  const groups = isStudent(me) ? STUDENT_NAV : STAFF_NAV;
  const out: NavGroupView[] = [];
  for (const g of groups) {
    const items: NavLink[] = [];
    for (const it of g.items) {
      if (it.hub) {
        const pages = tabPages(me, it.hub);
        if (!pages.length) continue;
        items.push({ label: it.label, desc: it.desc ?? '', href: adminUrl(pages[0].slug, pages[0].args), hub: it.hub, slugs: pages.map((p) => p.slug) });
        continue;
      }
      const slug = it.slug!;
      if (isHiddenPage(slug)) continue;
      if (isScheduler(me) && !SCHEDULER_PAGES.includes(slug)) continue;
      if (it.superOnly && !isSuperAdmin(me)) continue;
      if (it.office && !isOffice(me)) continue;
      if (it.notScheduler && isScheduler(me)) continue;
      if (it.notAdmin && isAdmin(me)) continue;
      if (it.module && !canAccessModule(me, slug)) continue;
      items.push({ label: it.label, desc: it.desc ?? '', href: adminUrl(slug), slugs: [slug, ...(isAdmin(me) ? it.withSlugs ?? [] : [])] });
    }
    // Nhóm chỉ còn một mục thì hiện thẳng mục đó ở ngoài cùng, không làm menu thả xuống.
    if (items.length) out.push({ id: items.length > 1 ? g.id : undefined, label: items.length > 1 ? g.label : undefined, desc: g.desc, items });
  }
  return out;
}

/** Thanh tab dưới cùng trên điện thoại: tối đa 4 mục theo vai trò, đã lọc theo quyền. */
export interface TabBarItem { slug: string; label: string; icon: 'dashboard' | 'calendar' | 'card' | 'bell' | 'check' | 'people' | 'inbox'; href: string; badge?: boolean }
interface Cand extends Omit<TabBarItem, 'href'> { args?: Record<string, string | number> }
const TAB_CANDIDATES: Record<string, Cand[]> = {
  hoc_vien: [{ slug: 'dashboard', label: 'Tổng quan', icon: 'dashboard' }, { slug: 'lich-ca-nhan', label: 'Lịch học', icon: 'calendar' }, { slug: 'thanh-toan', label: 'Học phí', icon: 'card' }, { slug: 'thong-bao', label: 'Thông báo', icon: 'bell' }],
  giao_vien: [{ slug: 'dashboard', label: 'Tổng quan', icon: 'dashboard' }, { slug: 'lich-ca-nhan', label: 'Lịch', icon: 'calendar' }, { slug: 'lich-hoc', label: 'Điểm danh', icon: 'check', args: { bang: 1 } }, { slug: 'thong-bao', label: 'Thông báo', icon: 'bell' }],
  sap_lich: [{ slug: 'viec-hom-nay', label: 'Việc hôm nay', icon: 'inbox', badge: true }, { slug: 'hoc-vien', label: 'Học viên', icon: 'people' }, { slug: 'lich-tong', label: 'Lịch tổng', icon: 'calendar' }, { slug: 'thong-bao', label: 'Thông báo', icon: 'bell' }, { slug: 'dashboard', label: 'Tổng quan', icon: 'dashboard' }],
  admin: [{ slug: 'dashboard', label: 'Tổng quan', icon: 'dashboard' }, { slug: 'hoc-vien', label: 'Học viên', icon: 'people' }, { slug: 'lich-ca-nhan', label: 'Lịch', icon: 'calendar' }, { slug: 'hoc-phi', label: 'Học phí', icon: 'card' }, { slug: 'thong-bao', label: 'Thông báo', icon: 'bell' }, { slug: 'lop-hoc', label: 'Lớp học', icon: 'people' }],
};

function tabAllowed(me: Me | null, slug: string): boolean {
  if (isStudent(me)) return true;
  if (isScheduler(me)) return SCHEDULER_PAGES.includes(slug);
  if (slug === 'lich-tong') return isOffice(me);
  return needsModule(slug) ? canAccessModule(me, slug) : true;
}

export function buildTabBar(me: Me | null): TabBarItem[] {
  if (!me) return [];
  return (TAB_CANDIDATES[me.role] ?? []).filter((t) => tabAllowed(me, t.slug)).slice(0, 4).map(({ args, ...t }) => ({ ...t, href: adminUrl(t.slug, args) }));
}
