/** Biểu ngữ "Hôm nay" ngay đầu Tổng quan của Giáo viên và Học viên: vào là biết hôm nay có buổi hay không. */
import { dmy, esc } from '../html';

export const BANNER_CSS = `<style>
.dtlx-today{display:flex;flex-wrap:wrap;gap:10px 20px;align-items:center;border-radius:12px;padding:14px 18px;margin:0 0 14px;color:#1c2840;background:#f5f7fb;border:1px solid #e6eaf2}
.dtlx-today.has{background:#eff8f2;border-color:#cfe8d8}.dtlx-today.none{background:#f5f7fb}
.dtlx-today-icon{font-size:26px;line-height:1}.dtlx-today-main{flex:1;min-width:240px}
.dtlx-today h3{color:#667085;margin:0;font-size:12px;letter-spacing:.06em;text-transform:uppercase;font-weight:700}.dtlx-today .big{font-size:19px;font-weight:700;line-height:1.3;margin:2px 0 8px;color:#1c2840}
.dtlx-today-chips{display:flex;flex-wrap:wrap;gap:8px}.dtlx-today-chip{background:#fff;border:1px solid #d5dfd9;border-radius:10px;padding:5px 12px;font-size:13.5px}.dtlx-today-chip b{font-size:14px}
.dtlx-today .next{color:#475467;font-size:14px}
</style>`;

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

export const CARDS_CSS = `<style>
.dtlx-tcards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:12px;margin:0 0 14px}
.dtlx-tcard{background:#fff;border-radius:12px;border:1px solid #e6eaf2;border-left:3px solid #1f4fd8;padding:14px 16px;display:flex;flex-direction:column;gap:8px}
.dtlx-tcard.done{border-left-color:#1b8f4e}.dtlx-tcard.todo{border-left-color:#d64545}
.dtlx-tcard .t{font-size:22px;font-weight:700;color:#1c2840;line-height:1.1;font-variant-numeric:tabular-nums}.dtlx-tcard .n{font-size:16px;font-weight:600;color:#1c2840}
.dtlx-tcard .chips{display:flex;flex-wrap:wrap;gap:6px}.dtlx-tcard .chip{background:#eef1f7;color:#3d4a63;border-radius:999px;padding:2px 10px;font-size:13px}
.dtlx-tcard .go{display:flex;align-items:center;justify-content:center;min-height:46px;border-radius:10px;font-size:15px;font-weight:700;text-decoration:none;background:#0d2b6b;color:#fff;text-align:center;padding:0 14px}
.dtlx-tcard.done .go{background:#e4f4ea;color:#1d6b3a}.dtlx-tcard .wait{color:#667085;font-size:13px}
.dtlx-tcard .acts{display:flex;gap:8px;flex-wrap:wrap}.dtlx-tcard .acts a{flex:1;min-width:120px;display:flex;align-items:center;justify-content:center;min-height:44px;border-radius:10px;border:1px solid #cbd5e1;text-decoration:none;color:#0d2b6b;font-weight:700;background:#fff;text-align:center;padding:0 10px}
</style>`;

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
  return `<nav class="dtlx-tbar" aria-label="Việc của giáo viên"><style>.dtlx-tbar{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 14px}.dtlx-tbar a{flex:1 1 180px;display:flex;align-items:center;justify-content:center;min-height:46px;border-radius:12px;border:1px solid #cbd5e1;background:#fff;color:#0d2b6b;font-weight:700;text-decoration:none;padding:0 12px;text-align:center}.dtlx-tbar a[aria-current]{background:#0d2b6b;color:#fff;border-color:#0d2b6b}</style>${items.map(([k, l, u]) => `<a href="${esc(u)}"${k === active ? ' aria-current="page"' : ''}>${l}</a>`).join('')}</nav>`;
}
