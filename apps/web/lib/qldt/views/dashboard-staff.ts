/** Tổng quan riêng của Giáo viên và Sắp lịch: chỉ công việc của vai trò (lịch dạy, điểm danh, đề nghị chờ duyệt, lớp phụ trách). Không tài chính, không biểu đồ học viên.
 *  Bố cục: lời chào → hôm nay → lịch → số liệu → "Cần xử lý" (thẻ) → "Theo dõi" (thẻ). */
import { dmy, esc, numberFormat, url } from '../html';
import { Ctx, api } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import { BANNER_CSS, todayBanner, todayCards } from './today-banner';
import { buildCalendar } from './lich-ca-nhan';
import { btn, card, diffLines, empty, grid, group, hello, kpi, kpis, list, page, row, tag } from './dash-ui';

const WEEKDAY = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const dayLabel = (d: string) => `${WEEKDAY[new Date(d + 'T12:00:00Z').getUTCDay()]}, ${dmy(d)}`;
const vnTime = (iso: string) => { const t = Date.parse(iso); if (!Number.isFinite(t)) return ''; const x = new Date(t + 7 * 3600e3).toISOString(); return `${dmy(x.slice(0, 10))} ${x.slice(11, 16)}`; };

/** Thẻ "Lịch vừa thay đổi": từng buổi đổi ngày/giờ/giáo viên/xe trong 14 ngày, hiện rõ trước → sau. */
function changesCard(list_: any[], teacher: boolean): string {
  if (!list_.length) return '';
  const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10), upcoming = list_.filter((x) => x.date >= today).length;
  return card('Lịch vừa thay đổi', list(list_.map((x) => row({
    when: [dmy(x.date), x.start],
    title: x.className || x.type,
    tags: [tag(x.type, 'info')],
    meta: [x.vehicle && !(x.parts as string[]).some((p) => p.startsWith('Xe:')) ? 'Xe ' + x.vehicle : ''],
    extra: diffLines(x.parts) + `<span class="dd-meta block mt-[2px] [color:var(--dd-mt)] [font-size:12.5px] [line-height:1.45]">Đổi lúc ${esc(x.changedAt)}${x.by ? ' · bởi ' + esc(x.by) : ''}</span>`,
    act: btn(url('lich-ca-nhan', { ngay: x.date, che_do: 'day', event: x.id }), 'Xem trên lịch'),
  }))), {
    count: upcoming ? `${upcoming} buổi sắp tới` : list_.length, tone: upcoming ? 'warn' : '', full: true,
    sub: `${teacher ? 'Các buổi dạy của bạn bị đổi' : 'Các buổi học bị đổi ngày/giờ, giáo viên hoặc xe'} trong 14 ngày gần đây. Buổi đổi cũng được viền cam trên lịch.`,
  });
}

export async function staffDashboard(c: Ctx): Promise<string> {
  const r = await api<any>(c, '/dashboard/mine');
  if (r.status !== 200) return layoutStart(c, 'dashboard', 'Tổng quan') + `<div class="dtlx-qldt-flash dtlx-qldt-flash--error">${esc(r.data?.message || 'Không tải được Tổng quan.')}</div>` + layoutEnd();
  const d = r.data, teacher = d.role === 'teacher', st = d.stats;
  const cal = await buildCalendar(c, {}, teacher ? true : 'light');
  let h = layoutStart(c, 'dashboard', 'Tổng quan', cal ? { extraHead: cal.extraHead } : {}) + flash(c) + BANNER_CSS;
  let b = hello(c.me!.name, `${dayLabel(d.today)} · ${teacher ? 'Giáo viên' : 'Sắp lịch'}`);
  if (!teacher) {   // lối tắt tới "Việc hôm nay": mọi việc đang chờ ở một nơi
    const ib = await api<any>(c, '/inbox').catch(() => null), ibd = ib && ib.status === 200 ? ib.data : null;
    if (ibd) b += `<section class="dd-card dd-full !mb-[14px] [.dd-page_&]:[background:#fff] [.dd-page_&]:[border:1px_solid_var(--dd-line)] [.dd-page_&]:[border-radius:12px] [.dd-page_&]:[box-shadow:none] [.dd-page_&]:[padding:16px_18px] [.dd-page_&]:[margin:0_0_16px] [.dd-page_&]:[min-width:0] [.dd-grid_>_&.dd-card]:[margin:0] [&_h2]:[margin:0_0_12px] [&_h2]:[font-size:15px] [&_h2]:font-bold [&_h2]:[color:var(--dd-ink)] [&_h3]:[margin:14px_0_2px] [&_h3]:[font-size:12.5px] [&_h3]:font-bold [&_h3]:[color:var(--dd-mt)] max-[560px]:[.dd-page_&]:[padding:14px]"><div class="dd-head flex items-center flex-wrap [gap:6px_8px] [margin:0_0_4px] [&_h2]:![margin:0]"><h2>Việc hôm nay</h2><span class="dd-count${ibd.total ? ' bad' : ''} inline-block [border-radius:999px] [font-size:12px] font-semibold [line-height:1.5] [padding:0_9px] [background:#eef1f7] [color:#3d4a63] whitespace-nowrap [&.bad]:[background:var(--dd-bad-bg)] [&.bad]:[color:var(--dd-bad)] [&.warn]:[background:var(--dd-warn-bg)] [&.warn]:[color:var(--dd-warn)]">${ibd.total}</span></div>${ibd.total ? `<p class="dd-sub [margin:0_0_8px] [color:var(--dd-mt)] [font-size:13px] [line-height:1.5]">${(ibd.sections as any[]).slice(0, 4).map((x) => `${esc(x.title)} (${x.count})`).join(' · ')}</p>` : empty('Không còn việc nào đang chờ.')}<div class="dd-act !mt-[8px] [align-self:center] [flex:0_0_auto] flex gap-[6px] items-center [.dd-page_&_.dtlx-qldt-btn]:[margin:0] [.dd-page_&_.dtlx-qldt-btn]:whitespace-nowrap">${btn(url('viec-hom-nay'), ibd.total ? 'Xử lý ngay' : 'Mở Việc hôm nay', !!ibd.total)}</div></section>`;
  }

  // ---- hôm nay ----
  b += todayBanner({ role: teacher ? 'teacher' : 'scheduler', today: d.today, weekday: WEEKDAY[new Date(d.today + 'T12:00:00Z').getUTCDay()], items: (d.todayList as any[]).map((s) => ({ start: s.start, end: s.end, title: s.className || s.type, detail: [s.type, !teacher && s.teacher ? 'GV ' + s.teacher : '', s.vehicle ? 'Xe ' + s.vehicle : '', s.place].filter(Boolean).join(' · ') })), next: d.next && d.next.date > d.today ? { date: d.next.date, weekday: WEEKDAY[new Date(d.next.date + 'T12:00:00Z').getUTCDay()], start: d.next.start, end: d.next.end, title: d.next.className || d.next.type } : null });
  if (teacher) b += todayCards(d.todayList as any[], (id) => url('lich-nghiep-vu', { session_id: id }));

  // ---- lịch (giữ ở đầu trang như bản cũ) ----
  if (!cal.redirect) b += cal.html + `<p class="![margin:10px_0_14px]"><a class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url(teacher ? 'lich-ca-nhan' : 'lich-tong'))}">${teacher ? 'Mở trang lịch đầy đủ (lọc, in)' : 'Mở lịch tổng (giáo viên × giờ)'}</a></p>`;

  // ---- số liệu ----
  b += kpis(teacher
    ? [kpi('Buổi dạy hôm nay', String(st.today)), kpi('Buổi dạy tuần này', String(st.week)), kpi('Giờ dạy tuần này', numberFormat(st.weekHours, 1)), kpi('Giờ dạy tháng này', numberFormat(st.monthHours, 1)), kpi('Buổi chưa điểm danh', String(st.missing), st.missing ? 'warn' : 'ok')]
    : [kpi('Buổi học hôm nay', String(st.today)), kpi('Buổi học tuần này', String(st.week)), kpi('Giáo viên có lịch hôm nay', `${d.resources.teachersToday} / ${d.resources.teachers}`), kpi('Xe đang dùng hôm nay', String(d.resources.vehiclesToday)), kpi('Việc chờ bạn xử lý', String(d.pending.total + d.todo.schedule.length + d.todo.files.length), d.pending.total ? 'warn' : 'ok'), kpi('Lịch vừa đổi (sắp tới)', String(st.changed), st.changed ? 'warn' : 'ok')]);

  // ---- cần xử lý ----
  const todo: string[] = [];
  const watch: string[] = [];
  if (teacher) {
    todo.push(card('Buổi đã dạy, chưa điểm danh', st.missing ? list((d.missing as any[]).map((s) => row({
      when: [dmy(s.date), s.start], title: s.className || s.type, tags: [tag(s.type, 'info')], meta: [s.vehicle ? 'Xe ' + s.vehicle : ''],
      act: btn(url('lich-nghiep-vu', { session_id: s.id }), 'Điểm danh', true),
    }))) : empty('Bạn đã điểm danh đủ các buổi đã dạy.'), { count: st.missing || '', tone: 'bad' }));
    const waiting = d.waiting as any[], slots = d.slots as any[], need = waiting.length + slots.length;
    todo.push(card('Đề nghị liên quan đến tôi', (waiting.length ? `<h3>Chờ bạn duyệt</h3>${list(waiting.map((w) => row({ title: w.student, meta: [w.text], act: btn(url('dang-ky-lich'), 'Xem và duyệt') })))}` : '')
      + (slots.length ? `<h3>Đơn xin nghỉ của tôi đang chờ xử lý</h3>${list(slots.map((x) => row({ title: dmy(x.from) + (x.to !== x.from ? ' – ' + dmy(x.to) : ''), meta: [x.time, 'Đang chờ Sắp lịch xử lý'] })))}` : '')
      + (need ? '' : empty('Không có đề nghị nào cần theo dõi.')), { count: need || '', tone: 'bad' }));
    todo.push(changesCard(d.changes as any[], true));
    watch.push(card('Lớp tôi phụ trách', d.classes.length ? list((d.classes as any[]).map((k) => row({
      title: k.name, tags: [tag('Hạng ' + k.license)],
      meta: [`${k.students} / ${k.capacity || '∞'} học viên`, k.next ? 'Buổi tới: ' + dmy(k.next.slice(0, 10)) + ' ' + k.next.slice(11) : 'Chưa có buổi sắp tới'],
      act: btn(url('hoc-vien', { class_id: k.id }), 'Học viên'),
    }))) : empty('Bạn chưa được phân công lớp nào đang mở.'), { count: d.classes.length }));
  } else {
    const p = d.pending, t = d.todo;
    const items = p.items as any[];
    todo.push(card('Đề nghị chờ bạn duyệt', (items.length ? list(items.map((i) => row({ title: `#${i.id} · ${i.student}`, meta: [i.text], act: btn(url(i.page), 'Xử lý') }))) + (p.total > items.length ? `<p class="dd-sub [margin:0_0_8px] [color:var(--dd-mt)] [font-size:13px] [line-height:1.5]">Và ${p.total - items.length} đề nghị khác.</p>` : '') : empty('Không có đề nghị nào đang chờ bạn.'))
      + `<div class="dd-act !mt-[10px] !flex-wrap [align-self:center] [flex:0_0_auto] flex gap-[6px] items-center [.dd-page_&_.dtlx-qldt-btn]:[margin:0] [.dd-page_&_.dtlx-qldt-btn]:whitespace-nowrap">${p['dang-ky-lich'] ? btn(url('dang-ky-lich'), `Duyệt đăng ký / đổi giờ (${p['dang-ky-lich']})`) : ''}${p['xin-nghi'] ? btn(url('xin-nghi') + '#xu-ly-nghi', `Xử lý giáo viên xin nghỉ (${p['xin-nghi']})`) : ''}</div>`, { count: p.total || '', tone: 'bad' }));
    todo.push(card('Lịch hôm nay còn thiếu giáo viên / xe', d.gaps.length ? list((d.gaps as any[]).map((s) => row({
      when: [s.start], title: s.className || s.type,
      tags: [!s.teacher ? tag('Chưa có giáo viên', 'bad') : '', !s.vehicle ? tag('Chưa có xe', 'bad') : ''].filter(Boolean),
      act: btn(url('lich-tong'), 'Xếp lịch'),
    }))) : empty('Mọi buổi thực hành hôm nay đã đủ giáo viên và xe.'), { count: d.gaps.length || '', tone: 'bad' }));
    todo.push(changesCard(d.changes as any[], false));
    const sched = (t.schedule as any[]).slice(0, 8), files = (t.files as any[]).slice(0, 8);
    watch.push(card('Học viên tôi phụ trách', (sched.length ? `<h3>Cần xếp thêm lịch thực hành (${t.schedule.length})</h3>${list(sched.map((x) => row({ title: x.name, meta: [x.need.join(' · ')], act: btn(url('hoc-vien', { action: 'xem', id: x.id }), 'Hồ sơ') })))}` : '')
      + (files.length ? `<h3>Hồ sơ chờ hoàn thiện (${t.files.length})</h3>${list(files.map((x) => row({ title: x.name, meta: [x.status], act: btn(url('hoc-vien', { action: 'sua', id: x.id }), 'Cập nhật') })))}` : '')
      + (!sched.length && !files.length ? empty('Học viên của bạn đã được xếp đủ lịch và hồ sơ đầy đủ.') : '')
      + `<div class="dd-act !mt-[12px] [align-self:center] [flex:0_0_auto] flex gap-[6px] items-center [.dd-page_&_.dtlx-qldt-btn]:[margin:0] [.dd-page_&_.dtlx-qldt-btn]:whitespace-nowrap">${btn(url('hoc-vien', { owner: 'me' }), 'Danh sách học viên của tôi')}</div>`, { count: t.mine }));
    watch.unshift(card('Giáo viên chưa có lịch tuần này', d.resources.idleWeek.length ? list((d.resources.idleWeek as any[]).map((x) => row({ title: x.fullName, act: btn(url('gio-day', { gv: x.id }), 'Giờ dạy') }))) : empty('Tất cả giáo viên đều đã có lịch trong tuần.'), { count: d.resources.idleWeek.length || '', tone: 'warn' }));
  }
  b += group('Cần xử lý') + grid(todo);

  // ---- theo dõi ----
  if (!teacher && d.alerts) {
    const a = d.alerts, total = a.counts.vehicles + a.counts.teachers + a.counts.students + a.counts.unattended;
    const li = (x: any) => row({ when: [dmy(x.date)], title: x.name, tags: x.over ? [tag('Đã quá hạn', 'bad')] : [], meta: [x.what] });
    const col = (title: string, n: number, rows: string[]) => (rows.length ? `<div><h3>${esc(title)} (${n})</h3>${list(rows)}</div>` : '');
    watch.push(card('Cảnh báo sớm', (total ? '' : empty('Không có giấy tờ sắp hết hạn hay buổi chưa điểm danh.')) + `<div class="grid [grid-template-columns:repeat(auto-fit,_minmax(min(100%,_280px),_1fr))] [gap:4px_28px]">`
      + col('Buổi đã qua chưa điểm danh', a.counts.unattended, (a.unattended as any[]).map((s) => row({ when: [dmy(s.date), s.start], title: s.className, meta: ['GV ' + (s.teacher || '—')] })))
      + col('Xe sắp hết hạn giấy tờ', a.counts.vehicles, (a.vehicles as any[]).map(li))
      + col('Giáo viên sắp hết hạn giấy phép', a.counts.teachers, (a.teachers as any[]).map(li))
      + col('Học viên sắp hết hạn giấy khám sức khỏe', a.counts.students, (a.students as any[]).map(li)) + '</div>', { count: total || '', tone: 'bad', full: true }));
  }
  watch.push(card('Thông báo chưa đọc', (d.notifications.length ? list((d.notifications as any[]).map((n) => row({ title: n.title, meta: [vnTime(n.at) + (n.message ? ' · ' + n.message : '')] }))) : empty('Không có thông báo mới.')), { count: d.notifications.length || '', more: [url('thong-bao'), 'Tất cả thông báo'], full: !teacher }));
  b += group('Theo dõi') + grid(watch);

  return h + page(b) + layoutEnd(cal ? cal.scripts : []);
}
