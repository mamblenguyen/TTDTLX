/** Thành phần giao diện dùng chung của các trang Tổng quan (mọi vai trò). Kiểu dáng ở public/legacy/qldt-dash.css, mọi luật nằm trong .dd-page. */
import { esc } from '../html';
import { BTN_A_PRIMARY_SM, BTN_A_SM } from '../btn-classes';

export const DASH_CSS = '';   // CSS đã nằm trong tw.css
/** Bọc toàn bộ nội dung Tổng quan để các luật kiểu dáng chỉ áp dụng trong trang này. */
export const page = (inner: string) => `<div class="dd-page">${DASH_CSS}${inner}</div>`;

export const hello = (name: string, line: string) => `<div class="dd-hello flex flex-wrap items-baseline [gap:4px_12px] [margin:0_0_14px] [&_h2]:[margin:0] [&_h2]:[font-size:20px] [&_h2]:font-bold [&_h2]:[color:var(--dd-ink)] [&_span]:[color:var(--dd-mt)] [&_span]:[font-size:14px]"><h2>Xin chào, ${esc(name)}</h2><span>${esc(line)}</span></div>`;
export const group = (label: string) => `<h2 class="dd-group [margin:22px_0_10px] [font-size:12px] font-bold [letter-spacing:.06em] uppercase [color:var(--dd-mt)] flex items-center gap-[10px]">${esc(label)}</h2>`;
export const grid = (cards: string[]) => `<div class="dd-grid grid [grid-template-columns:repeat(2,_minmax(0,_1fr))] gap-[16px] [align-items:start] [&_>_.dd-full]:[grid-column:1_/_-1] max-[900px]:[grid-template-columns:minmax(0,_1fr)] [&_>_.dtlx-qldt-card]:[margin:0]">${cards.filter(Boolean).join('')}</div>`;

export type Tone = '' | 'bad' | 'warn' | 'ok' | 'info';
export const tag = (text: string, tone: Tone = '') => `<span class="dd-tag${tone ? ' ' + tone : ''} inline-block [border-radius:999px] [font-size:12px] font-semibold [line-height:1.5] [padding:0_9px] [background:#eef1f7] [color:#3d4a63] whitespace-nowrap [&.bad]:[background:var(--dd-bad-bg)] [&.bad]:[color:var(--dd-bad)] [&.warn]:[background:var(--dd-warn-bg)] [&.warn]:[color:var(--dd-warn)] [&.ok]:[background:var(--dd-ok-bg)] [&.ok]:[color:var(--dd-ok)] [&.info]:[background:#e8f0ff] [&.info]:[color:#1c4f9c]">${esc(text)}</span>`;

/** Ô số liệu: tone 'warn' tô đỏ con số (cần chú ý), 'ok' tô xanh. */
export const kpi = (label: string, value: string, tone: '' | 'warn' | 'ok' = '') => `<div class="dd-kpi${tone ? ' ' + tone : ''} [background:#fff] [border:1px_solid_var(--dd-line)] [border-radius:12px] [padding:12px_14px] [min-width:0] [&_b]:block [&_b]:[font-size:24px] [&_b]:[line-height:1.15] [&_b]:font-bold [&_b]:[color:var(--dd-ink)] [&_b]:[font-variant-numeric:tabular-nums] [&_b]:[overflow-wrap:anywhere] [&_small]:block [&_small]:mt-[2px] [&_small]:[color:var(--dd-mt)] [&_small]:[font-size:12.5px] [&_small]:[line-height:1.35] [&.warn_b]:[color:var(--dd-bad)] [&.ok_b]:[color:var(--dd-ok)] max-[560px]:[&_b]:[font-size:21px]"><b>${esc(value)}</b><small>${esc(label)}</small></div>`;
export const kpis = (items: string[]) => `<div class="dd-kpis grid [grid-template-columns:repeat(auto-fit,_minmax(min(100%,_150px),_1fr))] gap-[12px] [margin:0_0_4px] [.dd-page_>_&]:mb-[16px]">${items.join('')}</div>`;

export interface CardOpts { count?: number | string; tone?: Tone; full?: boolean; more?: [href: string, label: string]; sub?: string; id?: string }
/** Thẻ: tiêu đề + số lượng (chỉ tô màu khi cần chú ý) + liên kết "xem tất cả" bên phải. */
export function card(title: string, body: string, o: CardOpts = {}): string {
  const count = o.count !== undefined && o.count !== '' ? `<span class="dd-count${o.tone ? ' ' + o.tone : ''} inline-block [border-radius:999px] [font-size:12px] font-semibold [line-height:1.5] [padding:0_9px] [background:#eef1f7] [color:#3d4a63] whitespace-nowrap [&.bad]:[background:var(--dd-bad-bg)] [&.bad]:[color:var(--dd-bad)] [&.warn]:[background:var(--dd-warn-bg)] [&.warn]:[color:var(--dd-warn)]">${esc(String(o.count))}</span>` : '';
  const more = o.more ? `<a class="dd-more [.dd-head_&]:[margin-left:auto] [.dd-head_&]:[font-size:13px] [.dd-head_&]:font-semibold [.dd-head_&]:[color:var(--dd-accent)] [.dd-head_&]:[text-decoration:none] [.dd-head_&]:whitespace-nowrap [.dd-head_&:hover]:[text-decoration:underline]" href="${esc(o.more[0])}">${esc(o.more[1])}</a>` : '';
  return `<section class="dd-card${o.full ? ' dd-full' : ''} [.dd-page_&]:[background:#fff] [.dd-page_&]:[border:1px_solid_var(--dd-line)] [.dd-page_&]:[border-radius:12px] [.dd-page_&]:[box-shadow:none] [.dd-page_&]:[padding:16px_18px] [.dd-page_&]:[margin:0_0_16px] [.dd-page_&]:[min-width:0] [.dd-grid_>_&.dd-card]:[margin:0] [&_h2]:[margin:0_0_12px] [&_h2]:[font-size:15px] [&_h2]:font-bold [&_h2]:[color:var(--dd-ink)] [&_h3]:[margin:14px_0_2px] [&_h3]:[font-size:12.5px] [&_h3]:font-bold [&_h3]:[color:var(--dd-mt)] max-[560px]:[.dd-page_&]:[padding:14px]"${o.id ? ` id="${esc(o.id)}"` : ''}><div class="dd-head flex items-center flex-wrap [gap:6px_8px] [margin:0_0_4px] [&_h2]:![margin:0]"><h2>${esc(title)}</h2>${count}${more}</div>${o.sub ? `<p class="dd-sub [margin:0_0_8px] [color:var(--dd-mt)] [font-size:13px] [line-height:1.5]">${esc(o.sub)}</p>` : ''}${body}</section>`;
}

export interface RowOpts { when?: [string, string?]; title: string; tags?: string[]; meta?: string[]; extra?: string; act?: string }
/** Một hàng: [thời gian] [tiêu đề + nhãn + dòng phụ] [thao tác]. meta là các dòng phụ (đã escape ở đây). */
export function row(o: RowOpts): string {
  const when = o.when ? `<div class="dd-when [flex:0_0_96px] [line-height:1.35] [align-self:flex-start] pt-[1px] [&_b]:block [&_b]:[font-size:14px] [&_b]:font-bold [&_b]:[color:var(--dd-ink)] [&_b]:[font-variant-numeric:tabular-nums] [&_span]:block [&_span]:[font-size:12.5px] [&_span]:[color:var(--dd-mt)] [&_span]:[font-variant-numeric:tabular-nums] max-[560px]:[flex:0_0_100%] max-[560px]:flex max-[560px]:gap-[8px] max-[560px]:items-baseline"><b>${esc(o.when[0])}</b>${o.when[1] ? `<span>${esc(o.when[1])}</span>` : ''}</div>` : '';
  const meta = (o.meta ?? []).filter(Boolean).map((m) => `<span class="dd-meta block mt-[2px] [color:var(--dd-mt)] [font-size:12.5px] [line-height:1.45]">${esc(m)}</span>`).join('');
  return `<li class="dd-row flex items-center [gap:6px_14px] [padding:11px_0] [border-top:1px_solid_#eef1f6] [.dd-list_>_&:first-child]:[border-top:0] max-[560px]:flex-wrap">${when}<div class="dd-main [flex:1] [min-width:0] [line-height:1.45] [align-self:flex-start] [&_strong]:[font-size:14px] [&_strong]:font-semibold [&_strong]:[color:var(--dd-ink)] max-[560px]:[flex:1_1_calc(100%_-_110px)]"><strong>${esc(o.title)}</strong> ${(o.tags ?? []).join(' ')}${meta}${o.extra ?? ''}</div>${o.act ? `<div class="dd-act [align-self:center] [flex:0_0_auto] flex gap-[6px] items-center [.dd-page_&_.dtlx-qldt-btn]:[margin:0] [.dd-page_&_.dtlx-qldt-btn]:whitespace-nowrap">${o.act}</div>` : ''}</li>`;
}
export const list = (rows: string[]) => `<ul class="dd-list [list-style:none] [margin:0] [padding:0]">${rows.join('')}</ul>`;
export const empty = (text: string) => `<p class="dd-empty [margin:4px_0_0] [color:var(--dd-mt)] [font-size:14px]">${esc(text)}</p>`;
export const btn = (href: string, label: string, primary = false) => `<a class="dtlx-qldt-btn dtlx-qldt-btn-sm ${primary ? 'dtlx-qldt-btn-primary ' + BTN_A_PRIMARY_SM : BTN_A_SM}" href="${esc(href)}">${esc(label)}</a>`;

/** "Giờ: A  →  B" (chuỗi từ API) thành các dòng Trước/Sau; chuỗi không đúng dạng thì hiện nguyên văn. */
export function diffLines(parts: string[]): string {
  const rows = parts.map((p) => {
    const i = p.indexOf(': '), key = i > 0 ? p.slice(0, i) : '', m = (i > 0 ? p.slice(i + 2) : p).split(/\s+→\s+/);
    return m.length === 2 && key ? `<dt>${esc(key)}</dt><dd><s>${esc(m[0].trim())}</s><i>→</i><b>${esc(m[1].trim())}</b></dd>` : `<dt></dt><dd>${esc(p)}</dd>`;
  });
  return rows.length ? `<dl class="dd-diff grid [grid-template-columns:82px_minmax(0,_1fr)] [gap:2px_8px] [margin:6px_0_2px] [font-size:13px] [line-height:1.45] [&_dt]:[margin:0] [&_dt]:[color:var(--dd-mt)] [&_dt]:font-semibold [&_dd]:[margin:0] [&_dd]:[min-width:0] [&_dd]:[overflow-wrap:anywhere] [&_s]:[color:var(--dd-mt)] [&_s]:[text-decoration-thickness:1px] [&_i]:[font-style:normal] [&_i]:[color:var(--dd-mt)] [&_i]:[margin:0_4px] [&_b]:[color:var(--dd-ink)] [&_b]:font-semibold max-[560px]:[grid-template-columns:minmax(0,_1fr)] max-[560px]:[&_dt]:mt-[4px]">${rows.join('')}</dl>` : '';
}
