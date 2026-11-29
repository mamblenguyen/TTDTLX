/** Biểu ngữ "Hôm nay" ngay đầu Tổng quan của Giáo viên và Học viên: vào là biết hôm nay có buổi hay không. */
import { dmy, esc } from '../html';
import { assetUrl } from '../assets';

export const BANNER_CSS = `<link rel="stylesheet" href="${assetUrl('/legacy/inline/today-banner.css')}">`;

export interface TodayItem { start: string; end: string; title: string; detail: string }

/** who: 'bạn' + động từ theo vai trò; items: các buổi hôm nay; next: buổi gần nhất sau hôm nay (nếu có). */
export function todayBanner(opts: { role: 'teacher' | 'student' | 'scheduler'; today: string; weekday: string; items: TodayItem[]; next?: { date: string; weekday: string; start: string; end: string; title: string } | null }): string {
  const teacher = opts.role === 'teacher', sched = opts.role === 'scheduler', n = opts.items.length;
  const noun = teacher ? 'buổi dạy' : 'buổi học';
  
  if (n) {
    return `<section class="dtlx-today has" aria-label="Lịch hôm nay"><div class="dtlx-today-icon">📅</div><div class="dtlx-today-main"><h3>Hôm nay · ${esc(opts.weekday)}, ${esc(dmy(opts.today))}</h3><div class="big">Hôm nay ${sched ? "có" : "bạn CÓ"} ${n} ${noun}${sched ? " trong lịch" : ""}</div><div class="dtlx-today-chips">${opts.items.map((i) => `<div class="dtlx-today-chip"><b>${esc(i.start || '—')}${i.end ? '–' + esc(i.end) : ''}</b> · ${esc(i.title)}${i.detail ? ' · ' + esc(i.detail) : ''}</div>`).join('')}</div></div></section>`;
  }
  return `<section class="dtlx-today none" aria-label="Lịch hôm nay"><div class="dtlx-today-icon">😌</div><div class="dtlx-today-main"><h3>Hôm nay · ${esc(opts.weekday)}, ${esc(dmy(opts.today))}</h3><div class="big">Hôm nay ${sched ? "không có" : "bạn KHÔNG có"} ${noun}${sched ? " nào trong lịch" : ""}</div>${opts.next ? `<div class="next">${noun.charAt(0).toUpperCase() + noun.slice(1)} tiếp theo: <b>${esc(opts.next.weekday)}, ${esc(dmy(opts.next.date))} · ${esc(opts.next.start)}${opts.next.end ? '–' + esc(opts.next.end) : ''}</b> · ${esc(opts.next.title)}</div>` : `<div class="next">Chưa có ${noun} nào sắp tới.</div>`}</div></section>`;
}

export const CARDS_CSS = `<link rel="stylesheet" href="${assetUrl('/legacy/inline/today-banner-2.css')}">`;

/** Thẻ lớn cho từng buổi dạy hôm nay của giáo viên: giờ, lớp, học viên/xe/địa điểm và nút Điểm danh một chạm. */
export function todayCards(items: any[], attendanceUrl: (id: number) => string): string {
  if (!items.length) return '';
  return CARDS_CSS + `<section aria-label="Việc hôm nay"><div class="dtlx-tcards">${items.map((s) => {
    const done = !!s.attended, ready = !!s.ended;
    const chips = [s.students ? `${s.students} học viên` : '', s.vehicle ? `Xe ${s.vehicle}` : '', s.place || '', s.type || ''].filter(Boolean).map((x) => `<span class="chip">${esc(x)}</span>`).join('');
    const go = done ? `<a class="go" href="${esc(attendanceUrl(s.id))}">✓ Đã điểm danh — xem lại</a>` : ready ? `<a class="go" href="${esc(attendanceUrl(s.id))}">Điểm danh ngay</a>` : `<a class="go" href="${esc(attendanceUrl(s.id))}">Xem danh sách học viên</a><span class="wait">Điểm danh được sau ${esc(s.end || 'giờ kết thúc')}.</span>`;
    return `<article class="dtlx-tcard ${done ? 'done' : ready ? 'todo' : ''}"><div class="t">${esc(s.start)}–${esc(s.end)}</div><div class="n">${esc(s.className || s.type)}</div><div class="chips">${chips}</div>${go}</article>`;
  }).join('')}</div></section>`;
}

/** Thanh chuyển nhanh giữa các việc của giáo viên (một chỗ cho lịch dạy, nghỉ dạy và giờ dạy). */
export function teacherBar(active: 'lich' | 'nghi' | 'gio', url: (slug: string) => string): string {
  const items: [string, string, string][] = [['lich', '📅 Lịch dạy của tôi', url('lich-ca-nhan')], ['nghi', '🌴 Xin nghỉ dạy & lịch nghỉ', url('xin-nghi')], ['gio', '⏱ Giờ dạy đã tích lũy', url('gio-day')]];
  return `<nav class="dtlx-tbar" aria-label="Việc của giáo viên"><link rel="stylesheet" href="${assetUrl('/legacy/inline/today-banner-3.css')}">${items.map(([k, l, u]) => `<a href="${esc(u)}"${k === active ? ' aria-current="page"' : ''}>${l}</a>`).join('')}</nav>`;
}
