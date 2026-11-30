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
    return `<section class="dtlx-today has flex flex-wrap [gap:10px_20px] items-center [border-radius:12px] [padding:14px_18px] [margin:0_0_14px] [color:#1c2840] [background:#f5f7fb] [border:1px_solid_#e6eaf2] [&.has]:[background:#eff8f2] [&.has]:[border-color:#cfe8d8] [&.none]:[background:#f5f7fb] [&_h3]:[color:#667085] [&_h3]:[margin:0] [&_h3]:[font-size:12px] [&_h3]:[letter-spacing:.06em] [&_h3]:uppercase [&_h3]:font-bold [&_.next]:[color:#475467] [&_.next]:[font-size:14px]" aria-label="Lịch hôm nay"><div class="[font-size:26px] [line-height:1]">📅</div><div class="[flex:1] min-w-[240px]"><h3>Hôm nay · ${esc(opts.weekday)}, ${esc(dmy(opts.today))}</h3><div class="big [.dtlx-today_&]:[font-size:19px] [.dtlx-today_&]:font-bold [.dtlx-today_&]:[line-height:1.3] [.dtlx-today_&]:[margin:2px_0_8px] [.dtlx-today_&]:[color:#1c2840]">Hôm nay ${sched ? "có" : "bạn CÓ"} ${n} ${noun}${sched ? " trong lịch" : ""}</div><div class="flex flex-wrap gap-[8px]">${opts.items.map((i) => `<div class="[background:#fff] [border:1px_solid_#d5dfd9] [border-radius:10px] [padding:5px_12px] [font-size:13.5px] [&_b]:[font-size:14px]"><b>${esc(i.start || '—')}${i.end ? '–' + esc(i.end) : ''}</b> · ${esc(i.title)}${i.detail ? ' · ' + esc(i.detail) : ''}</div>`).join('')}</div></div></section>`;
  }
  return `<section class="dtlx-today none flex flex-wrap [gap:10px_20px] items-center [border-radius:12px] [padding:14px_18px] [margin:0_0_14px] [color:#1c2840] [background:#f5f7fb] [border:1px_solid_#e6eaf2] [&.has]:[background:#eff8f2] [&.has]:[border-color:#cfe8d8] [&.none]:[background:#f5f7fb] [&_h3]:[color:#667085] [&_h3]:[margin:0] [&_h3]:[font-size:12px] [&_h3]:[letter-spacing:.06em] [&_h3]:uppercase [&_h3]:font-bold [&_.next]:[color:#475467] [&_.next]:[font-size:14px]" aria-label="Lịch hôm nay"><div class="[font-size:26px] [line-height:1]">😌</div><div class="[flex:1] min-w-[240px]"><h3>Hôm nay · ${esc(opts.weekday)}, ${esc(dmy(opts.today))}</h3><div class="big [.dtlx-today_&]:[font-size:19px] [.dtlx-today_&]:font-bold [.dtlx-today_&]:[line-height:1.3] [.dtlx-today_&]:[margin:2px_0_8px] [.dtlx-today_&]:[color:#1c2840]">Hôm nay ${sched ? "không có" : "bạn KHÔNG có"} ${noun}${sched ? " nào trong lịch" : ""}</div>${opts.next ? `<div class="next">${noun.charAt(0).toUpperCase() + noun.slice(1)} tiếp theo: <b>${esc(opts.next.weekday)}, ${esc(dmy(opts.next.date))} · ${esc(opts.next.start)}${opts.next.end ? '–' + esc(opts.next.end) : ''}</b> · ${esc(opts.next.title)}</div>` : `<div class="next">Chưa có ${noun} nào sắp tới.</div>`}</div></section>`;
}

export const CARDS_CSS = `<link rel="stylesheet" href="${assetUrl('/legacy/inline/today-banner-2.css')}">`;

/** Thẻ lớn cho từng buổi dạy hôm nay của giáo viên: giờ, lớp, học viên/xe/địa điểm và nút Điểm danh một chạm. */
export function todayCards(items: any[], attendanceUrl: (id: number) => string): string {
  if (!items.length) return '';
  return CARDS_CSS + `<section aria-label="Việc hôm nay"><div class="grid [grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr))] gap-[12px] [margin:0_0_14px]">${items.map((s) => {
    const done = !!s.attended, ready = !!s.ended;
    const chips = [s.students ? `${s.students} học viên` : '', s.vehicle ? `Xe ${s.vehicle}` : '', s.place || '', s.type || ''].filter(Boolean).map((x) => `<span class="chip">${esc(x)}</span>`).join('');
    const go = done ? `<a class="go" href="${esc(attendanceUrl(s.id))}">✓ Đã điểm danh — xem lại</a>` : ready ? `<a class="go" href="${esc(attendanceUrl(s.id))}">Điểm danh ngay</a>` : `<a class="go" href="${esc(attendanceUrl(s.id))}">Xem danh sách học viên</a><span class="wait [.dtlx-tcard_&]:[color:#667085] [.dtlx-tcard_&]:[font-size:13px]">Điểm danh được sau ${esc(s.end || 'giờ kết thúc')}.</span>`;
    return `<article class="dtlx-tcard ${done ? 'done' : ready ? 'todo' : ''} [&.done]:[border-left-color:#1b8f4e] [&.todo]:[border-left-color:#d64545] [&_.t]:[font-size:22px] [&_.t]:font-bold [&_.t]:[color:#1c2840] [&_.t]:[line-height:1.1] [&_.t]:[font-variant-numeric:tabular-nums] [&_.n]:[font-size:16px] [&_.n]:font-semibold [&_.n]:[color:#1c2840] [&_.chips]:flex [&_.chips]:flex-wrap [&_.chips]:gap-[6px] [&_.chip]:[background:#eef1f7] [&_.chip]:[color:#3d4a63] [&_.chip]:[border-radius:999px] [&_.chip]:[padding:2px_10px] [&_.chip]:[font-size:13px] [&_.go]:flex [&_.go]:items-center [&_.go]:justify-center [&_.go]:min-h-[46px] [&_.go]:[border-radius:10px] [&_.go]:[font-size:15px] [&_.go]:font-bold [&_.go]:[text-decoration:none] [&_.go]:[background:#0d2b6b] [&_.go]:[color:#fff] [&_.go]:text-center [&_.go]:[padding:0_14px] [&.done_.go]:[background:#e4f4ea] [&.done_.go]:[color:#1d6b3a] [&_.acts]:flex [&_.acts]:gap-[8px] [&_.acts]:flex-wrap [&_.acts_a]:[flex:1] [&_.acts_a]:min-w-[120px] [&_.acts_a]:flex [&_.acts_a]:items-center [&_.acts_a]:justify-center [&_.acts_a]:min-h-[44px] [&_.acts_a]:[border-radius:10px] [&_.acts_a]:[border:1px_solid_#cbd5e1] [&_.acts_a]:[text-decoration:none] [&_.acts_a]:[color:#0d2b6b] [&_.acts_a]:font-bold [&_.acts_a]:[background:#fff] [&_.acts_a]:text-center [&_.acts_a]:[padding:0_10px]"><div class="t">${esc(s.start)}–${esc(s.end)}</div><div class="n">${esc(s.className || s.type)}</div><div class="chips">${chips}</div>${go}</article>`;
  }).join('')}</div></section>`;
}

/** Thanh chuyển nhanh giữa các việc của giáo viên (một chỗ cho lịch dạy, nghỉ dạy và giờ dạy). */
export function teacherBar(active: 'lich' | 'nghi' | 'gio', url: (slug: string) => string): string {
  const items: [string, string, string][] = [['lich', '📅 Lịch dạy của tôi', url('lich-ca-nhan')], ['nghi', '🌴 Xin nghỉ dạy & lịch nghỉ', url('xin-nghi')], ['gio', '⏱ Giờ dạy đã tích lũy', url('gio-day')]];
  return `<nav class="flex flex-wrap gap-[8px] [margin:0_0_14px] [&_a]:[flex:1_1_180px] [&_a]:flex [&_a]:items-center [&_a]:justify-center [&_a]:min-h-[46px] [&_a]:[border-radius:12px] [&_a]:[border:1px_solid_#cbd5e1] [&_a]:[background:#fff] [&_a]:[color:#0d2b6b] [&_a]:font-bold [&_a]:[text-decoration:none] [&_a]:[padding:0_12px] [&_a]:text-center [&_a[aria-current]]:[background:#0d2b6b] [&_a[aria-current]]:[color:#fff] [&_a[aria-current]]:[border-color:#0d2b6b]" aria-label="Việc của giáo viên"><link rel="stylesheet" href="${assetUrl('/legacy/inline/today-banner-3.css')}">${items.map(([k, l, u]) => `<a href="${esc(u)}"${k === active ? ' aria-current="page"' : ''}>${l}</a>`).join('')}</nav>`;
}
