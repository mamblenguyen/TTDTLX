/** Khung giao diện dùng chung – port của inc/qldt/layout.php (layout_start / layout_end / render_tabs / render_flash). */
import { esc, url } from './html';
import { Ctx, coQuyenModule, isAdmin, isOffice, isScheduler, isStudent, isSuperAdmin, needsModule } from './session';
import { assetUrl } from './assets';
import { NavGroup, NavItem, PAGE_LINKS, isHiddenPage, SCHEDULER_PAGES, STAFF_NAV, STUDENT_NAV, TAB_GROUPS, Tab, TabPage } from '../menu-data';

/** Toàn bộ CSS đã gộp trong tw.css (Tailwind): xem apps/web/styles/tailwind.css. */
/** wp_enqueue_script(..., true): in ở chân trang theo thứ tự enqueue. */
export const BASE_SCRIPTS = ['qldt', 'qldt-mobile', 'qldt-select', 'qldt-time24', 'dialog', 'qldt-table', 'qldt-a11y', 'qldt-offline', 'qldt-pwa', 'qldt-onboarding'];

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
      if (isHiddenPage(p.slug)) return false;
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
    html += '<nav class="dtlx-qldt-subtabs dtlx-no-print [@mediaprint]:!hidden flex flex-wrap gap-[8px] [margin:0_0_18px] [&_a]:[padding:7px_14px] [&_a]:[border:1px_solid_#d5dceb] [&_a]:[border-radius:999px] [&_a]:[background:#fff] [&_a]:[color:#3d4659] [&_a]:[font-size:13px] [&_a]:font-semibold [&_a]:[text-decoration:none] [&_a:hover]:[border-color:#0d2b6b] [&_a:hover]:[color:#0d2b6b] [&_a.is-active]:[background:#0d2b6b] [&_a.is-active]:[border-color:#0d2b6b] [&_a.is-active]:[color:#fff] max-[768px]:flex-wrap max-[768px]:[overflow:visible] max-[768px]:[gap:4px_6px] max-[768px]:[&_a]:[white-space:normal] max-[768px]:[&_a]:text-center" aria-label="Mục con">';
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
    if (!isHiddenPage(slug) && coQuyenModule(c.me, slug) && !(group && group === tabGroupOf(slug))) html += `<a class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url(slug))}">${esc(label)}</a> `;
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
        if (isHiddenPage(slug)) continue;
        if (isScheduler(c.me) && !SCHEDULER_PAGES.includes(slug)) continue;
        if (it.superOnly && !isSuperAdmin(c.me)) continue;
        if (it.office && !isOffice(c.me)) continue;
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
    html += `<div class="dtlx-qldt-mega-group${groupActive ? ' is-current' : ''}"><button type="button" class="dtlx-qldt-mega-trigger${groupActive ? ' is-active' : ''}" aria-expanded="false" aria-controls="${esc(panel)}">${esc(g.label)}${g.id === 'lich' ? badge(pending.total + (pending['bao-zalo'] ?? 0)) : ''}</button>`
      + `<div class="dtlx-qldt-mega-panel" id="${esc(panel)}"><div class="dtlx-qldt-mega-inner"><div class="dtlx-qldt-mega-intro"><strong>${esc(g.label)}</strong><p>${esc(g.desc)}</p></div><div class="dtlx-qldt-mega-links">`;
    for (const it of items) {
      const b = 'lich' === it.hub ? badge(pending.total + (pending['bao-zalo'] ?? 0)) : 'giao-vien-nghiep-vu' === it.slug ? badge(pending['giao-vien-nghiep-vu'] ?? 0) : '';
      html += `<a href="${esc(url(it.slug, it.args))}" class="${it.active ? 'is-active' : ''}"${it.active ? ' aria-current="page"' : ''}><span class="dtlx-qldt-mega-label">${esc(it.label)}${b}</span><span class="dtlx-qldt-mega-desc">${esc(it.desc)}</span></a>`;
    }
    html += '</div></div></div></div>';
  }
  return html;
}

/** Thanh tab dưới cùng trên điện thoại cho mọi vai trò: tối đa 4 trang hay dùng (đã lọc theo quyền) + "Thêm" mở menu đầy đủ. Ẩn trên màn hình rộng (CSS). */
const TAB_ICONS: Record<string, string> = {
  dashboard: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/>',
  card: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 0 0 4 0"/>',
  check: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 12l3 3 5-6"/>',
  people: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6M16 5.2a3 3 0 0 1 0 5.6M18 14.3c1.9.8 3 2.8 3 5.7"/>',
  inbox: '<path d="M3 13l3-8h12l3 8v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM3 13h5l1 3h6l1-3h5"/>',
  more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
};
interface TabCand { slug: string; label: string; icon: string; args?: Record<string, string | number>; badge?: 'total' }
/** Thứ tự ưu tiên theo vai trò; lấy 4 mục đầu mà người dùng được vào. */
const TAB_CANDIDATES: Record<string, TabCand[]> = {
  hoc_vien: [{ slug: 'dashboard', label: 'Tổng quan', icon: 'dashboard' }, { slug: 'lich-ca-nhan', label: 'Lịch học', icon: 'calendar' }, { slug: 'thanh-toan', label: 'Học phí', icon: 'card' }, { slug: 'thong-bao', label: 'Thông báo', icon: 'bell' }],
  giao_vien: [{ slug: 'dashboard', label: 'Tổng quan', icon: 'dashboard' }, { slug: 'lich-ca-nhan', label: 'Lịch tuần', icon: 'calendar' }, { slug: 'lich-hoc', label: 'Điểm danh', icon: 'check', args: { bang: 1 } }, { slug: 'thong-bao', label: 'Thông báo', icon: 'bell' }],
  sap_lich: [{ slug: 'dashboard', label: 'Tổng quan', icon: 'dashboard' }, { slug: 'lich-tong', label: 'Lịch tổng', icon: 'calendar' }, { slug: 'lich-hoc', label: 'Điểm danh', icon: 'check', args: { bang: 1 } }, { slug: 'dang-ky-lich', label: 'Duyệt đơn', icon: 'inbox', badge: 'total' }, { slug: 'thong-bao', label: 'Thông báo', icon: 'bell' }],
  admin: [{ slug: 'dashboard', label: 'Tổng quan', icon: 'dashboard' }, { slug: 'hoc-vien', label: 'Học viên', icon: 'people' }, { slug: 'lich-tong', label: 'Lịch tổng', icon: 'calendar' }, { slug: 'hoc-phi', label: 'Học phí', icon: 'card' }, { slug: 'thong-bao', label: 'Thông báo', icon: 'bell' }, { slug: 'lop-hoc', label: 'Lớp học', icon: 'people' }],
};
const tabIcon = (k: string) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TAB_ICONS[k]}</svg>`;
function tabAllowed(c: Ctx, slug: string): boolean {
  if (isStudent(c.me)) return true;
  if (isScheduler(c.me)) return SCHEDULER_PAGES.includes(slug);
  if (slug === 'lich-tong') return isOffice(c.me);
  return needsModule(slug) ? coQuyenModule(c.me, slug) : true;
}
export function roleTabBar(c: Ctx, current: string, pending: Pending): string {
  if (!c.me) return '';
  const items = (TAB_CANDIDATES[c.me.role] ?? []).filter((t) => tabAllowed(c, t.slug)).slice(0, 4);
  if (!items.length) return '';
  const known = items.some((t) => t.slug === current);
  const links = items.map((t) => {
    const on = t.slug === current, n = t.badge ? pending.total : 0;
    return `<a href="${esc(url(t.slug, t.args))}" class="dtlx-tabbar-item${on ? ' is-active' : ''}"${on ? ' aria-current="page"' : ''}><i class="max-[900px]:relative max-[900px]:inline-flex max-[900px]:[font-style:normal]">${tabIcon(t.icon)}${n > 0 ? `<b class="max-[900px]:absolute max-[900px]:top-[-5px] max-[900px]:left-[13px] max-[900px]:min-w-[17px] max-[900px]:h-[17px] max-[900px]:[padding:0_4px] max-[900px]:rounded-[9px] max-[900px]:bg-[#c62828] max-[900px]:text-[#fff] max-[900px]:text-[10px] max-[900px]:font-bold max-[900px]:[line-height:17px] max-[900px]:text-center" aria-label="${n} đơn cần xử lý">${n > 99 ? '99+' : n}</b>` : ''}</i><span>${esc(t.label)}</span></a>`;
  }).join('');
  return `<nav class="dtlx-tabbar dtlx-no-print" aria-label="Điều hướng chính" data-n="${items.length + 1}">${links}<button type="button" class="dtlx-tabbar-item dtlx-tabbar-more${known ? '' : ' is-active'}" aria-controls="dtlx-qldt-sidebar"><i class="max-[900px]:relative max-[900px]:inline-flex max-[900px]:[font-style:normal]">${tabIcon('more')}</i><span>Thêm</span></button></nav>
`;
}

/** Bộ lọc chi nhánh: chỉ hiện khi người dùng có từ 2 chi nhánh. Chọn một hoặc nhiều chi nhánh; rỗng hoặc chọn hết = không lọc thêm. */
export function branchFilterHtml(c: Ctx): string {
  const f = c.branchFilter;
  if (!f?.show || !c.me) return '';
  const sel = f.selected.filter((id) => f.branches.some((b) => b.id === id));
  const label = !sel.length || sel.length === f.branches.length ? 'Tất cả chi nhánh' : sel.length === 1 ? f.branches.find((b) => b.id === sel[0])!.name : `${sel.length} chi nhánh`;
  return `<div class="dtlx-branch-filter" id="dtlx-branch-filter">
<link rel="stylesheet" href="${assetUrl('/legacy/inline/layout.css')}">
<button type="button" aria-expanded="false" id="dtlx-branch-btn">${esc(label)}</button>
<form method="post" action="${esc(url('chi-nhanh', { action: 'loc' }))}" class="dtlx-branch-panel" id="dtlx-branch-panel"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me.csrf)}"><input type="hidden" name="back" value="${esc(new URL(c.req.url).pathname + new URL(c.req.url).search)}">
<h4>Lọc theo chi nhánh</h4><div class="links"><a data-all="1">Chọn tất cả</a><a data-all="0">Bỏ chọn</a></div>
${f.branches.map((b) => `<label><input type="checkbox" name="chi_nhanh[]" value="${b.id}"${sel.includes(b.id) ? ' checked' : ''}> ${esc(b.name)}</label>`).join('')}
<button type="submit" class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Áp dụng</button></form>
<script>(function(){var w=document.getElementById('dtlx-branch-filter'),b=document.getElementById('dtlx-branch-btn'),p=document.getElementById('dtlx-branch-panel');b.addEventListener('click',function(e){e.stopPropagation();var o=p.classList.toggle('is-open');b.setAttribute('aria-expanded',o)});document.addEventListener('click',function(e){if(!w.contains(e.target))p.classList.remove('is-open')});p.querySelectorAll('[data-all]').forEach(function(a){a.addEventListener('click',function(){p.querySelectorAll('input[type=checkbox]').forEach(function(i){i.checked=a.getAttribute('data-all')==='1'})})})})();</script></div>`;
}

export const roleLabel = (c: Ctx) => (isAdmin(c.me) ? (isSuperAdmin(c.me) ? 'Quản trị viên cấp cao' : 'Quản trị viên') : isScheduler(c.me) ? 'Sắp lịch' : isStudent(c.me) ? 'Học viên' : 'Giáo viên');

export interface LayoutOpts { pending?: Pending; extraHead?: string }

/** Mở đầu trang: <head>, thanh bên, thẻ <main>, tab, tiêu đề, nút phụ. */
export function layoutStart(c: Ctx, active: string, title: string, o: LayoutOpts = {}): string {
  const pending = o.pending ?? (c.pending as Pending | undefined) ?? noPending();
  const current = currentTabSlug(c, active);
  const name = c.me?.name ?? '';
  const tabBar = roleTabBar(c, current, pending);
  return `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<link rel="icon" type="image/png" sizes="192x192" href="/legacy/icons/icon-192.png">
<link rel="manifest" href="/admin/manifest.webmanifest">
<meta name="theme-color" content="#0d2b6b">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="QL đào tạo">
<link rel="apple-touch-icon" href="/legacy/icons/apple-touch-icon.png">
<title>${esc(title)} — Quản lý đào tạo</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Quicksand:wght@400;500;600;700&display=swap">
<link rel="stylesheet" href="${assetUrl('/legacy/tw.css')}">
<script>try{var v=parseInt(localStorage.getItem('dtlx-fs'),10);if(v>=0&&v<=3)document.documentElement.setAttribute('data-fs',v)}catch(e){}</script>
${o.extraHead ?? ''}</head>
<body class="dtlx-qldt-body${tabBar ? ' dtlx-has-tabbar' : ''}" data-role="${esc(c.me?.role ?? '')}" data-uid="${esc(String(c.me?.id ?? ''))}">
<div class="flex min-h-[100vh] w-full max-[900px]:block max-[900px]:pt-[58px] min-[901px]:block">
<button type="button" class="dtlx-qldt-menu-toggle" aria-expanded="false" aria-controls="dtlx-qldt-sidebar"><span></span><span></span><span></span><b>Danh mục</b></button>
<div class="dtlx-qldt-sidebar-backdrop" hidden></div>
<aside class="dtlx-qldt-sidebar dtlx-qldt-mega" id="dtlx-qldt-sidebar" aria-label="Danh mục quản lý">
<a class="dtlx-qldt-brand" href="${esc(url('dashboard'))}"><img class="[flex:0_0_auto] w-[38px] h-[38px] rounded-[9px] bg-[#fff] [object-fit:contain] block" src="/legacy/icons/icon-192.png" alt="" width="40" height="40"><div class="[min-width:0] overflow-hidden [text-overflow:ellipsis] [line-height:1.3]">${esc(c.siteName)}<span>Quản lý đào tạo</span></div></a>
<nav class="dtlx-qldt-nav">${nav(c, current, pending)}</nav>
${branchFilterHtml(c)}
<div class="dtlx-qldt-user"><span class="dtlx-qldt-user-avatar dtlx-qldt-user-avatar--empty">${esc([...name][0] ?? '')}</span>
<div class="dtlx-qldt-user-name">${esc(name)}</div>
<div class="dtlx-qldt-user-role">${esc(roleLabel(c))}</div>
<a href="${esc(url('dang-xuat'))}" class="dtlx-qldt-logout">Đăng xuất</a>
</div>
</aside>
${tabBar}<main class="dtlx-qldt-main">
${renderTabs(c, active, pending)}
<h1 class="[@mediaprint]:!hidden [body.dtlx-qldt-body_&]:font-bold [.dtlx-qldt-body_&]:[font-size:var(--fs-title)] [font-size:22px] font-semibold [color:#0d2b6b] [margin:0_0_22px] max-[560px]:[font-size:20px] max-[560px]:mb-[16px]">${esc(title)}</h1>
<div class="[@mediaprint]:!hidden [.dtlx-qldt-body_&]:flex [.dtlx-qldt-body_&]:flex-wrap [.dtlx-qldt-body_&]:justify-end [.dtlx-qldt-body_&]:gap-[10px] [.dtlx-qldt-body_&]:mb-[16px] [.dtlx-qldt-body_&:empty]:hidden">${pageLinks(c, active)}</div>
${zaloReminder(c, active, pending)}`;
}

/** Nhắc người sắp lịch còn học viên chờ báo Zalo (hiện trên các trang sắp lịch, sau mỗi thao tác xếp/đổi/hủy lịch). */
const ZALO_REMIND_PAGES = ['lich-tong', 'lich-hoc', 'lich-ca-nhan', 'lich-nghiep-vu', 'dang-ky-lich', 'lop-hoc', 'gio-day', 'xin-nghi'];
function zaloReminder(c: Ctx, active: string, pending: Pending): string {
  const n = pending['bao-zalo'] ?? 0;
  if (!n || !isOffice(c.me) || !ZALO_REMIND_PAGES.includes(active)) return '';
  return `<div class="dtlx-qldt-card dtlx-no-print [line-height:1.6]" role="status"><strong>${n} học viên cần báo qua Zalo</strong> về thay đổi lịch/học phí. <a href="${esc(url('bao-zalo'))}">Mở danh sách báo Zalo</a></div>
`;
}

/** Kết thúc trang: đóng thẻ và nạp script gốc (theo thứ tự enqueue). */
export function layoutEnd(extraScripts: string[] = []): string {
  const scripts = [...BASE_SCRIPTS, ...extraScripts].map((f) => `<script src="${assetUrl(`/legacy/js/${f}.js`)}"></script>`).join('\n');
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
