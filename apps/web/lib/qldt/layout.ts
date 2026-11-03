/** Khung giao diện dùng chung – port của inc/qldt/layout.php (layout_start / layout_end / render_tabs / render_flash). */
import { esc, url } from './html';
import { Ctx, coQuyenModule, isAdmin, isOffice, isScheduler, isStudent, isSuperAdmin } from './session';
import { NavGroup, NavItem, PAGE_LINKS, SCHEDULER_PAGES, STAFF_NAV, STUDENT_NAV, TAB_GROUPS, Tab, TabPage } from './menu-data';

const V = '?ver=1';
export const CSS_HEAD = ['qldt', 'dialog', 'qldt-buttons', 'qldt-time24'];
/** wp_enqueue_script(..., true): in ở chân trang theo thứ tự enqueue. */
export const BASE_SCRIPTS = ['qldt', 'qldt-mobile', 'qldt-select', 'qldt-time24', 'dialog'];

/** Số đơn cần xử lý theo trang (flow_pending_counts) – điền dần khi làm các mô-đun duyệt đơn. */
export interface Pending { total: number; [slug: string]: number }
export const noPending = (): Pending => ({ total: 0 });

export const badge = (n: number) => (n > 0 ? ` <span class="dtlx-qldt-count" aria-label="${n} đơn cần xử lý">${n > 99 ? '99+' : n}</span>` : '');

/** daotaolaixe_qldt_tabs(): các tab (đã lọc theo quyền) của một nhóm. */
export function tabsOf(c: Ctx, groupId: string): Tab[] {
  const groups = TAB_GROUPS[groupId];
  if (!groups || isStudent(c.me)) return [];
  const out: Tab[] = [];
  for (const tab of groups) {
    const pages = tab.pages.filter((p) => {
      if (p.office && !isOffice(c.me)) return false;
      if (isScheduler(c.me) && !SCHEDULER_PAGES.includes(p.slug)) return false;
      if (p.module && !coQuyenModule(c.me, isScheduler(c.me) ? p.slug : p.perm ?? p.slug)) return false;
      return true;
    });
    if (pages.length) out.push({ ...tab, pages });
  }
  return out;
}
const tabPages = (c: Ctx, groupId: string): TabPage[] => tabsOf(c, groupId).flatMap((t) => t.pages);
export function tabGroupOf(slug: string): string {
  for (const [gid, tabs] of Object.entries(TAB_GROUPS)) if (tabs.some((t) => t.pages.some((p) => p.slug === slug))) return gid;
  return '';
}
const currentTabSlug = (c: Ctx, active: string) => ('lich-nghiep-vu' === active && c.q.get('session_id') ? 'lich-hoc' : active);

function renderTabs(c: Ctx, active: string, pending: Pending): string {
  const current = currentTabSlug(c, active);
  const gid = tabGroupOf(current);
  const tabs = gid ? tabsOf(c, gid) : [];
  if (tabs.length < 2 && (!tabs.length || tabs[0].pages.length < 2)) return '';
  let html = '<nav class="dtlx-qldt-tabs dtlx-no-print" aria-label="Chuyển trang">';
  let currentTab: Tab | null = null;
  for (const tab of tabs) {
    const isCur = tab.pages.some((p) => p.slug === current);
    if (isCur) currentTab = tab;
    const first = tab.pages[0];
    const count = tab.pages.reduce((n, p) => n + (pending[p.slug] ?? 0), 0);
    html += `<a href="${esc(url(first.slug, first.args))}" class="${isCur ? 'is-active' : ''}"${isCur ? ' aria-current="page"' : ''}>${esc(tab.label)}${badge(count)}</a>`;
  }
  html += '</nav>';
  if (currentTab && currentTab.pages.length > 1) {
    html += '<nav class="dtlx-qldt-subtabs dtlx-no-print" aria-label="Mục con">';
    for (const p of currentTab.pages) {
      const isCur = p.slug === current;
      html += `<a href="${esc(url(p.slug, p.args))}" class="${isCur ? 'is-active' : ''}"${isCur ? ' aria-current="page"' : ''}>${esc(p.label)}${badge(pending[p.slug] ?? 0)}</a>`;
    }
    html += '</nav>';
  }
  return html;
}

export function flash(c: Ctx): string {
  const msg = c.q.get('msg');
  if (!msg) return '';
  const type = c.q.get('type') === 'error' ? 'error' : 'success';
  return `<div class="dtlx-qldt-flash dtlx-qldt-flash--${type}">${esc(msg.trim())}</div>`;
}

function pageLinks(c: Ctx, active: string): string {
  if (isStudent(c.me)) return '';
  let html = '';
  const group = tabGroupOf(active);
  for (const [slug, label] of Object.entries(PAGE_LINKS[active] ?? {})) {
    if (coQuyenModule(c.me, slug) && !(group && group === tabGroupOf(slug))) html += `<a class="dtlx-qldt-btn dtlx-qldt-btn-sm" href="${esc(url(slug))}">${esc(label)}</a> `;
  }
  return html;
}

function nav(c: Ctx, current: string, pending: Pending): string {
  const groups: NavGroup[] = isStudent(c.me) ? STUDENT_NAV : STAFF_NAV;
  let html = '';
  for (const g of groups) {
    const items: (NavItem & { slug: string; args?: Record<string, string | number>; active: boolean })[] = [];
    for (const it of g.items) {
      if (it.hub) {
        const pages = tabPages(c, it.hub);
        if (!pages.length) continue;
        items.push({ ...it, slug: pages[0].slug, args: pages[0].args, active: pages.some((p) => p.slug === current) });
      } else {
        const slug = it.slug!;
        if (isScheduler(c.me) && !SCHEDULER_PAGES.includes(slug)) continue;
        if (it.module && !coQuyenModule(c.me, slug)) continue;
        items.push({ ...it, slug, active: slug === current });
      }
    }
    if (!items.length) continue;
    if (!g.id) {
      for (const it of items) html += `<a href="${esc(url(it.slug, it.args))}" class="dtlx-qldt-nav-link${it.active ? ' is-active' : ''}"${it.active ? ' aria-current="page"' : ''}>${esc(it.label)}</a>`;
      continue;
    }
    const groupActive = items.some((i) => i.active), panel = 'dtlx-qldt-mega-' + g.id;
    html += `<div class="dtlx-qldt-mega-group${groupActive ? ' is-current' : ''}"><button type="button" class="dtlx-qldt-mega-trigger${groupActive ? ' is-active' : ''}" aria-expanded="false" aria-controls="${esc(panel)}">${esc(g.label)}${g.id === 'lich' ? badge(pending.total) : ''}</button>`
      + `<div class="dtlx-qldt-mega-panel" id="${esc(panel)}"><div class="dtlx-qldt-mega-inner"><div class="dtlx-qldt-mega-intro"><strong>${esc(g.label)}</strong><p>${esc(g.desc)}</p></div><div class="dtlx-qldt-mega-links">`;
    for (const it of items) {
      const b = 'lich' === it.hub ? badge(pending.total) : 'giao-vien-nghiep-vu' === it.slug ? badge(pending['giao-vien-nghiep-vu'] ?? 0) : '';
      html += `<a href="${esc(url(it.slug, it.args))}" class="${it.active ? 'is-active' : ''}"${it.active ? ' aria-current="page"' : ''}><span class="dtlx-qldt-mega-label">${esc(it.label)}${b}</span><span class="dtlx-qldt-mega-desc">${esc(it.desc)}</span></a>`;
    }
    html += '</div></div></div></div>';
  }
  return html;
}

export const roleLabel = (c: Ctx) => (isAdmin(c.me) ? (isSuperAdmin(c.me) ? 'Quản trị viên cấp cao' : 'Quản trị viên') : isScheduler(c.me) ? 'Sắp lịch' : isStudent(c.me) ? 'Học viên' : 'Giáo viên');

export interface LayoutOpts { pending?: Pending; extraHead?: string }

/** Mở đầu trang: <head>, thanh bên, thẻ <main>, tab, tiêu đề, nút phụ. */
export function layoutStart(c: Ctx, active: string, title: string, o: LayoutOpts = {}): string {
  const pending = o.pending ?? (c.pending as Pending | undefined) ?? noPending();
  const current = currentTabSlug(c, active);
  const name = c.me?.name ?? '';
  const css = CSS_HEAD.map((f) => `<link rel="stylesheet" href="/legacy/${f}.css${V}">`).join('\n');
  return `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(title)} — Quản lý đào tạo</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Quicksand:wght@400;500;600;700&display=swap">
${css}
<link rel="stylesheet" href="/legacy/theme-bridge.css${V}">
${o.extraHead ?? ''}</head>
<body class="dtlx-qldt-body">
<div class="dtlx-qldt-shell">
<button type="button" class="dtlx-qldt-menu-toggle" aria-expanded="false" aria-controls="dtlx-qldt-sidebar"><span></span><span></span><span></span><b>Danh mục</b></button>
<div class="dtlx-qldt-sidebar-backdrop" hidden></div>
<aside class="dtlx-qldt-sidebar dtlx-qldt-mega" id="dtlx-qldt-sidebar" aria-label="Danh mục quản lý">
<a class="dtlx-qldt-brand" href="${esc(url('dashboard'))}">${esc(c.siteName)}<span>Quản lý đào tạo</span></a>
<nav class="dtlx-qldt-nav">${nav(c, current, pending)}</nav>
<div class="dtlx-qldt-user"><span class="dtlx-qldt-user-avatar dtlx-qldt-user-avatar--empty">${esc([...name][0] ?? '')}</span>
<div class="dtlx-qldt-user-name">${esc(name)}</div>
<div class="dtlx-qldt-user-role">${esc(roleLabel(c))}</div>
<a href="${esc(url('dang-xuat'))}" class="dtlx-qldt-logout">Đăng xuất</a>
</div>
</aside>
<main class="dtlx-qldt-main">
${renderTabs(c, active, pending)}
<h1 class="dtlx-qldt-page-title">${esc(title)}</h1>
<div class="dtlx-qldt-page-actions">${pageLinks(c, active)}</div>
`;
}

/** Kết thúc trang: đóng thẻ và nạp script gốc (theo thứ tự enqueue). */
export function layoutEnd(extraScripts: string[] = []): string {
  const scripts = [...BASE_SCRIPTS, ...extraScripts].map((f) => `<script src="/legacy/js/${f}.js${V}"></script>`).join('\n');
  return `</main>
</div>
${scripts}
</body>
</html>
`;
}

/** Thông báo tạm cho màn hình chưa được port (xóa dần khi từng mô-đun hoàn thành). */
export function notPorted(title: string): string {
  return `<div class="dtlx-qldt-card"><h2>Màn hình đang được chuyển sang hệ thống mới</h2><p>Chức năng “${esc(title)}” sẽ có sau khi mô-đun này được hoàn thiện. Xem <code>docs/GAP-ANALYSIS.md</code>.</p></div>`;
}
