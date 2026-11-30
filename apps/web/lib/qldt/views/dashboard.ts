/** views/dashboard.php – Tổng quan của nhân viên. (Cổng học viên: views/hoc-vien-portal.php, làm ở bước Cổng học viên.) */
import { dmy, esc, jsonAttr, numberFormat, url } from '../html';
import { Ctx, api, coQuyenModule, isStudent } from '../session';
import { isHiddenPage } from '../../menu-data';
import { flash, layoutEnd, layoutStart, notPorted } from '../layout';
import { btn, card, empty, grid, group, hello, kpi, kpis, list, page, row, tag } from './dash-ui';

interface Overview {
  counts: { students: number; classesOpen: number; classesAll: number; teachers: number };
  exam: { total: number; passed: number; rate: number };
  revenue: { labels: string[]; values: number[]; total: number; byDay: boolean; from: string; to: string; preset: string; presets: Record<string, string> };
  statusChart: Record<string, number>;
  openClasses: { id: number; name: string; licenseClass: string; teacher: string; studentCount: number; capacity: number; startDate: string }[];
}

export async function get(c: Ctx): Promise<string> {
  if (isStudent(c.me)) { const r = await (await import('./hoc-vien-portal')).portal(c); return r as any; }
  if (c.me && (c.me.role === 'giao_vien' || c.me.role === 'sap_lich')) return (await import('./dashboard-staff')).staffDashboard(c);
  const r = await api<Overview>(c, '/dashboard/overview', { query: { dt: c.q.get('dt') ?? undefined, dt_from: c.q.get('dt_from') ?? undefined, dt_to: c.q.get('dt_to') ?? undefined } });
  if (r.status !== 200) return layoutStart(c, 'dashboard', 'Tổng quan') + `<div class="dtlx-qldt-flash dtlx-qldt-flash--error">${esc((r.data as any)?.message || 'Không tải được số liệu Tổng quan.')}</div>` + layoutEnd();
  const o = r.data;
  const custom = o.revenue.preset === 'tuychon';
  let h = layoutStart(c, 'dashboard', 'Tổng quan') + flash(c);
  const ex = (await api<any>(c, "/dashboard/extras")).data;
  const todayStr = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  const todo = [pendingCard(c, ex.pending), todoCard(ex.todo), tasksCard(ex)];
  const watch = [watchCard(ex.watch), idleCard(ex.idle)].filter(Boolean);
  let b = hello(c.me!.name, `${dmy(todayStr)} · ${c.me!.superAdmin ? 'Quản trị viên cấp cao' : 'Quản trị viên'}`);
  b += kpis([kpi('Tổng học viên', String(o.counts.students)), kpi('Lớp đang mở / tổng số lớp', `${o.counts.classesOpen} / ${o.counts.classesAll}`), kpi('Giảng viên', String(o.counts.teachers)), kpi(`Tỷ lệ đạt sát hạch (${o.exam.total} lượt)`, `${o.exam.rate}%`)]);
  b += group('Cần xử lý') + grid(todo.filter(Boolean));
  if (watch.length) b += group('Theo dõi') + grid(watch);
  b += group('Số liệu');
  b += `
<div class="grid [grid-template-columns:minmax(0,_1.35fr)_minmax(0,_1fr)] gap-[20px] max-[1100px]:[grid-template-columns:1fr]">
<section class="dtlx-qldt-card">
<div class="[.dtlx-qldt-body_&_p]:[font-size:var(--fs-small)] [.dtlx-qldt-body_&_p]:[color:#4b5565] flex justify-between items-start gap-[12px] [&_h2]:mb-[3px] [&_p]:[margin:0] [&_p]:[color:#7a8190] [&_p]:[font-size:12px] [&_a]:[font-size:12px] [&_a]:[color:#0d2b6b] [&_a]:[background-color:white] [&_a]:[text-decoration:none] [&_a]:whitespace-nowrap max-[560px]:flex-col">
<div>
<h2>Doanh thu học phí</h2>
<p>${esc(`${dmy(o.revenue.from)} – ${dmy(o.revenue.to)} · ${o.revenue.byDay ? 'theo ngày' : 'theo tháng'} · Tổng ${numberFormat(o.revenue.total)} VNĐ`)}</p>
</div><a href="${esc(url('hoc-phi'))}">Xem công nợ</a>
</div>
<form method="get" class="dtlx-revenue-filter" id="dtlx-revenue-filter">
<div class="dtlx-qldt-field"><label for="dtlx-dt">Khoảng thời gian</label><select name="dt" id="dtlx-dt">${Object.entries(o.revenue.presets).map(([k, label]) => `<option value="${esc(k)}"${o.revenue.preset === k ? " selected='selected'" : ''}>${esc(label)}</option>`).join('')}</select></div>
<div class="dtlx-qldt-field dtlx-revenue-custom"${custom ? '' : ' hidden'}><label for="dtlx-dt-from">Từ ngày</label><input type="date" id="dtlx-dt-from" name="dt_from" value="${esc(o.revenue.from)}"></div>
<div class="dtlx-qldt-field dtlx-revenue-custom"${custom ? '' : ' hidden'}><label for="dtlx-dt-to">Đến ngày</label><input type="date" id="dtlx-dt-to" name="dt_to" value="${esc(o.revenue.to)}"></div>
<button class="dtlx-qldt-btn dtlx-qldt-btn-primary dtlx-revenue-custom inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]"${custom ? '' : ' hidden'}>Xem</button>
</form>
<script>(function(){var f=document.getElementById('dtlx-revenue-filter');if(!f)return;var s=f.elements.dt;s.addEventListener('change',function(){if(s.value==='tuychon'){f.querySelectorAll('.dtlx-revenue-custom').forEach(function(n){n.hidden=false;});}else{f.submit();}});})();</script>
<div class="w-[100%] min-h-[260px] overflow-hidden mt-[10px] [&_canvas]:block [&_canvas]:max-w-[100%]">
<canvas
data-dtlx-chart
data-unit="VNĐ"
data-labels="${jsonAttr(o.revenue.labels)}"
data-values="${jsonAttr(o.revenue.values)}">
</canvas>
</div>
</section>
<section class="dtlx-qldt-card">
<div class="[.dtlx-qldt-body_&_p]:[font-size:var(--fs-small)] [.dtlx-qldt-body_&_p]:[color:#4b5565] flex justify-between items-start gap-[12px] [&_h2]:mb-[3px] [&_p]:[margin:0] [&_p]:[color:#7a8190] [&_p]:[font-size:12px] [&_a]:[font-size:12px] [&_a]:[color:#0d2b6b] [&_a]:[background-color:white] [&_a]:[text-decoration:none] [&_a]:whitespace-nowrap max-[560px]:flex-col">
<div>
<h2>Trạng thái học viên</h2>
<p>Phân bố hồ sơ hiện tại</p>
</div><a href="${esc(url('hoc-vien'))}">Xem học viên</a>
</div>
<div class="w-[100%] min-h-[260px] overflow-hidden mt-[10px] [&_canvas]:block [&_canvas]:max-w-[100%]"><canvas data-dtlx-chart data-unit="học viên" data-labels="${jsonAttr(['Đang học', 'Bảo lưu', 'Chờ thi', 'Đã đạt', 'Đã cấp'])}" data-values="${jsonAttr(Object.values(o.statusChart))}"></canvas></div>
</section>
</div>

<div class="dtlx-qldt-card">
<h2>Lớp học đang mở</h2>
<div class="dtlx-qldt-table-wrap [background:#fff] [border-radius:10px] overflow-x-auto [box-shadow:0_2px_10px_rgba(13,43,107,.06)] [.dtlx-qldt-body_&]:max-w-[100%] [.dtlx-qldt-body_&]:mb-[20px] max-[768px]:[overflow:visible] max-[768px]:[background:transparent] max-[768px]:[box-shadow:none] max-[768px]:[border-radius:0] [&:has(>_.dtlx-qldt-doc-table)]:[overflow:visible] [&:has(>_.dtlx-qldt-doc-table)]:[border:0] [&:has(>_.dtlx-qldt-doc-table)]:[background:transparent]">
<table class="dtlx-qldt-table">
<thead>
<tr>
<th>Tên lớp</th>
<th>Hạng đào tạo</th>
<th>Giáo viên phụ trách</th>
<th>Sĩ số</th>
<th>Khai giảng</th>
</tr>
</thead>
<tbody>
`;
  if (o.openClasses.length) for (const l of o.openClasses) b += `<tr><td>${esc(l.name)}</td><td>${esc(l.licenseClass)}</td><td>${esc(l.teacher || '—')}</td><td>${l.studentCount} / ${l.capacity}</td><td>${esc(l.startDate ? dmy(l.startDate) : '—')}</td></tr>\n`;
  else b += '<tr><td colspan="5" class="[.dtlx-qldt-body_&]:[color:#4b5565] max-[640px]:[.dtlx-qldt-body_table.dtlx-qldt-table[data-cards]_tbody_td&]:block max-[640px]:[.dtlx-qldt-body_table.dtlx-qldt-table[data-cards]_tbody_td&]:text-center max-[640px]:[.dtlx-qldt-body_table.dtlx-qldt-table[data-cards]_tbody_td&::before]:hidden [padding:30px] text-center [color:#999] max-[768px]:[table.dtlx-qldt-table.dtlx-cards_td&]:block max-[768px]:[table.dtlx-qldt-table.dtlx-cards_td&]:text-center max-[768px]:[table.dtlx-qldt-table.dtlx-cards_td&::before]:hidden">Chưa có lớp nào đang mở.</td></tr>\n';
  b += `</tbody>
</table>
</div>
</div>
`;
  b += financeSummary(ex.finance);
  b += `<details class="dtlx-qldt-card"><summary class="!cursor-pointer !font-bold">Căn cứ cấu hình nghiệp vụ</summary>
<p>Luật Trật tự, an toàn giao thông đường bộ 2024; Nghị định 94/2026/NĐ-CP; Thông tư 14/2025/TT-BXD (sửa đổi bởi Thông tư 17/2026/TT-BXD); Thông tư 108/2026/TT-BCA về sát hạch. Chỉ tiêu giờ, km và mô phỏng được lưu riêng theo từng lớp để quản trị viên cập nhật đúng hạng và thời điểm áp dụng; hệ thống không tự coi giá trị mặc định là căn cứ pháp lý.</p></details>`;
  return h + page(b) + layoutEnd();
}

/* ---------------- Các thẻ phụ của Tổng quan ---------------- */
const ymd = (s: string) => dmy(s);

/** finance_summary: thẻ Thu chi (JS gốc thu gọn thành nút "Thu chi từ … đến …"). */
function financeSummary(f: any): string {
  if (!f) return '';
  const stat = (k: string, label: string) => `<div class="[background:#fff] [border-radius:10px] [padding:18px_20px] [box-shadow:0_2px_10px_rgba(13,43,107,.06)] max-[560px]:[padding:15px_16px]"><div class="[font-size:26px] font-semibold [color:#0d2b6b]">${esc(numberFormat(f[k]))}</div><div class="[font-size:12px] [color:#666] [.dtlx-qldt-body_&]:[font-size:var(--fs-small)] [.dtlx-qldt-body_&]:[color:#4b5565] [font-size:13px] [color:#777] mt-[4px]">${label} (VNĐ)</div></div>`;
  return `<div class="dtlx-qldt-card"><h2>Thu chi từ ${esc(f.from)} đến ${esc(f.to)}</h2>
    <form method="get" class="dtlx-qldt-form"><div class="dtlx-qldt-field-row">
    <div class="dtlx-qldt-field"><label>Từ ngày</label><input type="date" name="from" required value="${esc(f.from)}"></div>
    <div class="dtlx-qldt-field"><label>Đến ngày</label><input type="date" name="to" required value="${esc(f.to)}"></div>
    </div><button class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Xem báo cáo</button></form>
    <div class="grid [grid-template-columns:repeat(auto-fit,_minmax(180px,_1fr))] gap-[16px] mb-[26px] max-[1100px]:[grid-template-columns:repeat(2,_minmax(0,1fr))] max-[560px]:[grid-template-columns:1fr] max-[560px]:gap-[10px]">${stat('income', 'Tổng thu')}${stat('expense', 'Tổng chi')}${stat('net', 'Chênh lệch thu chi')}
    </div>
    <p>Thu học phí: ${esc(numberFormat(f.tuition))}; thu khác: ${esc(numberFormat(f.other_income))}; chi xe: ${esc(numberFormat(f.vehicle))}; chi khác: ${esc(numberFormat(f.other_expense))} VNĐ.</p>
    <p>Chênh lệch tính theo tiền thực thu và chi phí đã ghi nhận trong kỳ. Đây chưa phải lợi nhuận kế toán; chưa tính khấu hao, chi phí chưa nhập và các khoản phải thu/phải trả.</p></div>
`;
}

/** flow_pending_card: đơn chờ xử lý. */
function pendingCard(c: Ctx, p: any): string {
  if (isStudent(c.me)) return '';
  const items = p.items as any[];
  const acts: string[] = [];
  if (p['lich-nghiep-vu']) acts.push(btn(url('lich-nghiep-vu'), `Duyệt đơn (${p['lich-nghiep-vu']})`));
  if (p['dang-ky-lich']) acts.push(btn(url('dang-ky-lich'), `Duyệt đăng ký lịch học (${p['dang-ky-lich']})`));
  if (p['yeu-cau']) acts.push(btn(url('yeu-cau'), `Xác nhận thanh toán (${p['yeu-cau']})`));
  if (p['xin-nghi']) acts.push(btn(url('xin-nghi') + '#xu-ly-nghi', `Xử lý giáo viên nghỉ (${p['xin-nghi']})`));
  if (p['giao-vien-nghiep-vu']) acts.push(btn(url('giao-vien-nghiep-vu'), `Xử lý xin nghỉ (${p['giao-vien-nghiep-vu']})`));
  const body = p.total
    ? list(items.map((i) => row({ title: `#${i.id} · ${i.student}`, meta: [i.text], act: btn(url(i.page), 'Xử lý') }))) + (p.total > items.length ? `<p class="[margin:0_0_8px] [color:var(--dd-mt)] [font-size:13px] [line-height:1.5]">Và ${p.total - items.length} đơn khác.</p>` : '') + (acts.length ? `<div class="!mt-[10px] !flex-wrap [align-self:center] [flex:0_0_auto] flex gap-[6px] items-center [.dd-page_&_.dtlx-qldt-btn]:[margin:0] [.dd-page_&_.dtlx-qldt-btn]:whitespace-nowrap">${acts.join('')}</div>` : '')
    : empty('Hiện không có đơn nào đang chờ bạn.');
  return card('Đơn cần xử lý', body, { count: p.total || '', tone: 'bad' });
}

/** scheduler_todo_card (chỉ Sắp lịch) */
function todoCard(t: any): string {
  if (!t) return '';
  const link = (id: number) => url('hoc-vien', { action: 'xem', id });
  const sched = (t.schedule as any[]).slice(0, 12), files = (t.files as any[]).slice(0, 12), count = t.schedule.length + t.files.length;
  const body = (count ? '' : empty('Không có việc nào cần xử lý. Học viên của bạn đã được xếp đủ lịch theo tiến độ.'))
    + (sched.length ? `<h3>Cần xếp thêm lịch thực hành (${t.schedule.length})</h3>${list(sched.map((s) => row({ title: s.name, meta: [s.need.join(' · ')], act: btn(link(s.id), 'Hồ sơ') })))}${t.schedule.length > 12 ? `<p class="[margin:0_0_8px] [color:var(--dd-mt)] [font-size:13px] [line-height:1.5]">Và ${t.schedule.length - 12} học viên khác.</p>` : ''}` : '')
    + (files.length ? `<h3>Hồ sơ chờ hoàn thiện hoặc duyệt (${t.files.length})</h3>${list(files.map((f) => row({ title: f.name, meta: [f.status], act: btn(link(f.id), 'Mở') })))}` : '')
    + `<div class="!mt-[12px] !flex-wrap [align-self:center] [flex:0_0_auto] flex gap-[6px] items-center [.dd-page_&_.dtlx-qldt-btn]:[margin:0] [.dd-page_&_.dtlx-qldt-btn]:whitespace-nowrap">${btn(url('lich-tong'), 'Mở lịch tổng để xếp lịch', true)}${btn(url('hoc-vien', { owner: 'me' }), 'Học viên của tôi')}</div>`;
  return card('Việc cần làm của tôi', body, { count: count || '', tone: 'bad', sub: `Bạn đang phụ trách ${t.mine} học viên.` });
}

/** load_idle_card (chỉ admin) */
function idleCard(i: any): string {
  if (!i) return '';
  const range = `${dmy(i.from).slice(0, 5)}–${dmy(i.to)}`;
  const body = !i.teachers ? empty('Chưa có giáo viên nào.')
    : !i.idle.length ? empty(`Tất cả giáo viên đều đã có giờ dạy trong tuần (${range}).`)
      : list((i.idle as any[]).slice(0, 8).map((t) => row({ title: t.fullName, act: btn(url('gio-day', { gv: t.id }), 'Giờ dạy') })));
  return card('Giáo viên chưa có giờ dạy tuần này', body, { count: i.idle.length || '', tone: 'warn', sub: i.idle.length ? `Tuần ${range}` : '', more: [url('gio-day'), 'Xem giờ dạy'] });
}

/** home_tasks (phần "Việc cần làm"): đơn chờ theo loại, hồ sơ học phí quá hạn. */
function tasksCard(ex: any): string {
  const rows: string[] = [];
  for (const t of (ex.tasks as any[]).filter((x) => !isHiddenPage(x.page))) rows.push(row({ title: t.kind === 'don' ? `${t.n} đơn chờ` : `${t.n} · ${t.label}`, meta: t.kind === 'don' ? [t.label] : [], act: btn(url(t.page), t.kind === 'don' ? 'Mở danh sách xử lý' : 'Mở danh sách') }));
  if (ex.late?.count > 0) rows.push(row({ title: `${ex.late.count} hồ sơ có học phí quá hạn`, tags: [tag(numberFormat(ex.late.amount) + ' VNĐ', 'bad')], act: btn(url('hoc-phi'), 'Kiểm tra công nợ') }));
  if (!rows.length) return '';
  return card('Việc cần làm', list(rows), { count: rows.length });
}

/** home_tasks (phần "Lịch và điểm danh cần theo dõi"). */
function watchCard(w: any): string {
  if (!w) return '';
  let body = '';
  for (const [label, items] of [['Buổi sắp tới trong 7 ngày', w.upcoming], ['Buổi đã kết thúc, chưa điểm danh trong 30 ngày', w.missing]] as [string, any[]][]) {
    if (!items.length) continue;
    body += `<h3>${esc(label)} (${items.length})</h3>${list(items.slice(0, 10).map((i) => row({ title: i.text, act: btn(url('lich-nghiep-vu', { session_id: i.id }), 'Mở') })))}`;
    if (items.length > 10) body += '<p class="[margin:0_0_8px] [color:var(--dd-mt)] [font-size:13px] [line-height:1.5]">Hiển thị 10 buổi đầu. Mở Lịch học / Điểm danh để xem thêm.</p>';
  }
  return card('Lịch và điểm danh cần theo dõi', body || empty('Không có buổi nào cần theo dõi.'), { more: [url('lich-hoc', { bang: 1 }), 'Mở điểm danh'] });
}

void ymd;
