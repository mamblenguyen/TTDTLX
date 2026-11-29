/** Thành phần giao diện dùng chung của các trang Tổng quan (mọi vai trò). Kiểu dáng ở public/legacy/qldt-dash.css, mọi luật nằm trong .dd-page. */
import { esc } from '../html';
import { BTN_A_PRIMARY_SM, BTN_A_SM } from '../btn-classes';

export const DASH_CSS = '';   // CSS đã nằm trong tw.css
/** Bọc toàn bộ nội dung Tổng quan để các luật kiểu dáng chỉ áp dụng trong trang này. */
export const page = (inner: string) => `<div class="dd-page">${DASH_CSS}${inner}</div>`;

export const hello = (name: string, line: string) => `<div class="dd-hello"><h2>Xin chào, ${esc(name)}</h2><span>${esc(line)}</span></div>`;
export const group = (label: string) => `<h2 class="dd-group">${esc(label)}</h2>`;
export const grid = (cards: string[]) => `<div class="dd-grid">${cards.filter(Boolean).join('')}</div>`;

export type Tone = '' | 'bad' | 'warn' | 'ok' | 'info';
export const tag = (text: string, tone: Tone = '') => `<span class="dd-tag${tone ? ' ' + tone : ''}">${esc(text)}</span>`;

/** Ô số liệu: tone 'warn' tô đỏ con số (cần chú ý), 'ok' tô xanh. */
export const kpi = (label: string, value: string, tone: '' | 'warn' | 'ok' = '') => `<div class="dd-kpi${tone ? ' ' + tone : ''}"><b>${esc(value)}</b><small>${esc(label)}</small></div>`;
export const kpis = (items: string[]) => `<div class="dd-kpis">${items.join('')}</div>`;

export interface CardOpts { count?: number | string; tone?: Tone; full?: boolean; more?: [href: string, label: string]; sub?: string; id?: string }
/** Thẻ: tiêu đề + số lượng (chỉ tô màu khi cần chú ý) + liên kết "xem tất cả" bên phải. */
export function card(title: string, body: string, o: CardOpts = {}): string {
  const count = o.count !== undefined && o.count !== '' ? `<span class="dd-count${o.tone ? ' ' + o.tone : ''}">${esc(String(o.count))}</span>` : '';
  const more = o.more ? `<a class="dd-more" href="${esc(o.more[0])}">${esc(o.more[1])}</a>` : '';
  return `<section class="dd-card${o.full ? ' dd-full' : ''}"${o.id ? ` id="${esc(o.id)}"` : ''}><div class="dd-head"><h2>${esc(title)}</h2>${count}${more}</div>${o.sub ? `<p class="dd-sub">${esc(o.sub)}</p>` : ''}${body}</section>`;
}

export interface RowOpts { when?: [string, string?]; title: string; tags?: string[]; meta?: string[]; extra?: string; act?: string }
/** Một hàng: [thời gian] [tiêu đề + nhãn + dòng phụ] [thao tác]. meta là các dòng phụ (đã escape ở đây). */
export function row(o: RowOpts): string {
  const when = o.when ? `<div class="dd-when"><b>${esc(o.when[0])}</b>${o.when[1] ? `<span>${esc(o.when[1])}</span>` : ''}</div>` : '';
  const meta = (o.meta ?? []).filter(Boolean).map((m) => `<span class="dd-meta">${esc(m)}</span>`).join('');
  return `<li class="dd-row">${when}<div class="dd-main"><strong>${esc(o.title)}</strong> ${(o.tags ?? []).join(' ')}${meta}${o.extra ?? ''}</div>${o.act ? `<div class="dd-act">${o.act}</div>` : ''}</li>`;
}
export const list = (rows: string[]) => `<ul class="dd-list">${rows.join('')}</ul>`;
export const empty = (text: string) => `<p class="dd-empty">${esc(text)}</p>`;
export const btn = (href: string, label: string, primary = false) => `<a class="dtlx-qldt-btn dtlx-qldt-btn-sm ${primary ? 'dtlx-qldt-btn-primary ' + BTN_A_PRIMARY_SM : BTN_A_SM}" href="${esc(href)}">${esc(label)}</a>`;

/** "Giờ: A  →  B" (chuỗi từ API) thành các dòng Trước/Sau; chuỗi không đúng dạng thì hiện nguyên văn. */
export function diffLines(parts: string[]): string {
  const rows = parts.map((p) => {
    const i = p.indexOf(': '), key = i > 0 ? p.slice(0, i) : '', m = (i > 0 ? p.slice(i + 2) : p).split(/\s+→\s+/);
    return m.length === 2 && key ? `<dt>${esc(key)}</dt><dd><s>${esc(m[0].trim())}</s><i>→</i><b>${esc(m[1].trim())}</b></dd>` : `<dt></dt><dd>${esc(p)}</dd>`;
  });
  return rows.length ? `<dl class="dd-diff">${rows.join('')}</dl>` : '';
}
