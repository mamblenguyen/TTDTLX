/** Giờ dạy giáo viên – port của views/gio-day.php (xem theo ngày/tuần/tháng + lịch tuần từng giáo viên). */
import { esc, url } from '../html';
import { api } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import type { View } from '../router';
import { teacherBar } from './today-banner';

const SLUG = 'gio-day';
const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const TC: Record<string, string> = { 'Lý thuyết': 'lt', 'Thực hành': 'th', 'Mô phỏng': 'mp', 'Thi': 'thi' };
const DOW = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const dmy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`, dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const dowOf = (d: string) => (new Date(Date.parse(d + 'T12:00:00Z')).getUTCDay() + 6) % 7;
const addDay = (d: string, n: number) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const mins = (t: string) => { const m = /^(\d{2}):(\d{2})$/.exec(t); return m ? +m[1] * 60 + +m[2] : -1; };
const num = (v: number) => { const s = (Math.round(v * 100) / 100).toFixed(2).replace('.', ','); const [i, f] = s.split(','); const ip = i.replace(/\B(?=(\d{3})+(?!\d))/g, '.'); return f === '00' ? ip : ip + ',' + f.replace(/0$/, ''); };
const LEGEND = '<p class="dtlx-load-legend"><span class="dtlx-load-cell is-free is-legend">Trống</span> <span class="dtlx-load-cell is-busy type-lt">Lý thuyết</span> <span class="dtlx-load-cell is-busy type-th">Thực hành</span> <span class="dtlx-load-cell is-busy type-mp">Mô phỏng</span> <span class="dtlx-load-cell is-busy type-thi">Thi</span> <span class="dtlx-load-cell is-off">Nghỉ / ngoài giờ nhận dạy</span></p>';
const hh = (n: number) => String(n).padStart(2, '0') + ':00';

/** load_agenda_html: danh sách cho điện thoại. */
function agenda(d: any, ids: number[], from: string, to: string, all: boolean): string {
  let h = '<div class="hidden max-[768px]:block dtlx-ag-wrap">';
  for (const tid of ids) {
    let count = 0, m = 0, days = '';
    for (let x = from; x <= to; x = addDay(x, 1)) {
      const list: any[] = d.range[tid]?.[x] ?? [], isOff = (d.off[tid] ?? []).includes(x);
      if (!list.length && !isOff && !all) continue;
      let items = '';
      if (isOff) items += '<span class="dtlx-load-cell is-off max-[768px]:block max-[768px]:[padding:4px_8px] max-[768px]:rounded-[6px] max-[768px]:text-[13px] max-[768px]:[text-decoration:none] max-[768px]:text-[#0d2b6b]">Nghỉ</span>';
      for (const s of list) { count++; m += Math.max(0, mins(s.end) - mins(s.start)); items += `<a class="dtlx-load-cell is-busy type-${TC[s.type] ?? 'lt'} max-[768px]:block max-[768px]:[padding:4px_8px] max-[768px]:rounded-[6px] max-[768px]:text-[13px] max-[768px]:[text-decoration:none] max-[768px]:text-[#0d2b6b]" href="${esc(url('lich-ca-nhan', { ngay: x, event: s.id, che_do: 'week' }))}"><strong>${esc(s.start + '–' + s.end)}</strong> ${esc(s.class + ' · ' + s.type)}</a>`; }
      if (!items) items = '<span class="max-[768px]:text-[#8a93a5] max-[768px]:text-[13px]">Trống</span>';
      days += `<div class="max-[768px]:flex max-[768px]:gap-[10px] max-[768px]:[padding:6px_0] max-[768px]:[border-top:1px_dashed_#e8ecf4]"><span class="max-[768px]:[flex:0_0_62px] max-[768px]:font-bold max-[768px]:text-[13px] max-[768px]:text-[#344054]">${esc(DOW[dowOf(x)] + ' ' + dm(x))}</span><div class="max-[768px]:[flex:1] max-[768px]:[min-width:0] max-[768px]:flex max-[768px]:flex-col max-[768px]:gap-[4px]">${items}</div></div>`;
    }
    h += `<section class="dtlx-ag-teacher"><h4>${esc(d.teachers.find((t: any) => t.id === tid)?.name ?? '')} <small>${count} buổi · ${esc(num(m / 60))} giờ</small></h4>${days || '<p class="max-[768px]:text-[#8a93a5] max-[768px]:text-[13px]">Chưa có lịch trong kỳ.</p>'}</section>`;
  }
  return h + '</div>';
}

const cellHtml = (c: any, day: string, span: number) => `<td rowspan="${span}" class="dtlx-load-cell is-${esc(c.state)}${c.state === 'busy' ? ' type-' + (TC[c.type ?? ''] ?? 'lt') : ''}">${c.state === 'busy' ? `<a href="${esc(url('lich-ca-nhan', { ngay: day, event: c.session, che_do: 'week' }))}">${esc(c.text)}</a>` : c.state === 'off' ? 'Nghỉ' : ''}</td>`;

export const view: View = {
  async get(c) {
    const q: Record<string, string> = {};
    for (const k of ['che_do', 'ngay', 'gv', 'tuan']) { const v = c.q.get(k); if (v) q[k] = v; }
    const r = await api<any>(c, '/gio-day', { query: q });
    if (r.status >= 400) return redirect(url('dashboard'));
    const d = r.data, ids: number[] = d.teachers.map((t: any) => t.id);
    const link = (o: Record<string, string | number> = {}) => esc(url(SLUG, { che_do: d.mode, ngay: d.date, gv: d.gv, tuan: d.monday, ...o }));
    let h = layoutStart(c, SLUG, 'Giờ dạy giáo viên') + flash(c);
    h += c.me!.role === 'giao_vien' ? teacherBar('gio', (x) => url(x)) : '';
    h += `<div class="dtlx-qldt-card" id="tat-ca"><h2>Tất cả giáo viên</h2><form method="get" class="dtlx-revenue-filter"><input type="hidden" name="gv" value="${d.gv}"><input type="hidden" name="tuan" value="${esc(d.monday)}"><div class="dtlx-qldt-field"><label for="dtlx-mode">Xem</label><select name="che_do" id="dtlx-mode" onchange="this.form.submit()">${[['ngay', 'Theo ngày'], ['tuan', 'Theo tuần'], ['thang', 'Theo tháng']].map(([k, l]) => `<option value="${k}"${d.mode === k ? ' selected' : ''}>${l}</option>`).join('')}</select></div><div class="dtlx-qldt-field"><label for="dtlx-ngay">${d.mode === 'thang' ? 'Chọn ngày trong tháng' : d.mode === 'tuan' ? 'Chọn ngày trong tuần' : 'Ngày'}</label><input type="date" id="dtlx-ngay" name="ngay" value="${esc(d.date)}" onchange="this.form.submit()"></div></form>`;
    h += `<p class="dtlx-gd-nav"><a class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${link({ ngay: d.prev })}#tat-ca">← Trước</a> <strong>${esc(d.mode === 'ngay' ? dmy(d.from) : dmy(d.from) + ' – ' + dmy(d.to))}</strong> <a class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${link({ ngay: d.next })}#tat-ca">Sau →</a> <a class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${link({ ngay: d.today })}#tat-ca">Hôm nay</a></p>${LEGEND}`;
    const weekLink = esc(url(SLUG, { che_do: d.mode, ngay: d.date, gv: 0, tuan: '' }));
    void weekLink;
    const gvLink = (tid: number) => link({ gv: tid, tuan: addDay(d.date, -dowOf(d.date)) }) + '#luoi-tuan';
    if (!ids.length) h += '<p>Chưa có giáo viên.</p>';
    else if (d.mode === 'ngay') {
      h += agenda(d, ids, d.from, d.to, true);
      h += `<div class="dtlx-qldt-table-wrap max-[768px]:!hidden"><table class="dtlx-qldt-table dtlx-load-grid dtlx-load-hour-grid"><thead><tr><th>Giờ</th>${d.teachers.map((t: any) => `<th><a href="${gvLink(t.id)}">${esc(t.name)}</a></th>`).join('')}</tr></thead><tbody>`;
      for (let hr = d.hourStart; hr < d.hourEnd; hr++) {
        h += `<tr><th scope="row" class="dtlx-load-hour"><span>${hh(hr)}</span></th>`;
        for (const t of d.teachers) { const e = (d.dayCols[t.id] as any[]).find((x) => x.h === hr); if (e) h += cellHtml(e.cell, d.date, e.span); }
        h += '</tr>';
      }
      h += `<tr class="dtlx-load-hour-end"><th scope="row" class="dtlx-load-hour"><span>${hh(d.hourEnd)}</span></th><td colspan="${ids.length}" aria-hidden="true"></td></tr></tbody></table></div>`;
    } else {
      h += agenda(d, ids, d.from, d.to, false);
      const days: string[] = []; for (let x = d.from; x <= d.to; x = addDay(x, 1)) days.push(x);
      h += `<div class="dtlx-qldt-table-wrap max-[768px]:!hidden"><table class="dtlx-qldt-table dtlx-load-grid dtlx-load-range"><thead><tr><th>Giáo viên</th>${days.map((x) => `<th><a href="${link({ che_do: 'ngay', ngay: x })}#tat-ca">${esc(DOW[dowOf(x)] + ' ' + dm(x))}</a></th>`).join('')}${d.mode === 'thang' ? '<th>Tổng giờ</th>' : ''}</tr></thead><tbody>`;
      for (const t of d.teachers) {
        let total = 0;
        h += `<tr><th><a href="${gvLink(t.id)}">${esc(t.name)}</a></th>`;
        for (const x of days) {
          const list: any[] = d.range[t.id]?.[x] ?? [], isOff = (d.off[t.id] ?? []).includes(x);
          h += `<td class="${isOff ? 'dtlx-load-cell is-off' : ''}">${isOff ? 'Nghỉ' : ''}`;
          for (const s of list) {
            total += Math.max(0, mins(s.end) - mins(s.start));
            const cls = `dtlx-load-cell is-busy type-${TC[s.type] ?? 'lt'}`, href = esc(url('lich-ca-nhan', { ngay: x, event: s.id, che_do: 'week' }));
            h += d.mode === 'thang' ? `<a class="${cls} dtlx-load-dot" title="${esc(`${s.start}–${s.end} · ${s.class} · ${s.type}`)}" href="${href}">${esc(s.start)}</a>` : `<a class="${cls} dtlx-load-chip" href="${href}"><strong>${esc(s.start + '–' + s.end)}</strong><br>${esc(s.class + ' · ' + s.type)}</a>`;
          }
          h += '</td>';
        }
        h += (d.mode === 'thang' ? `<td><strong>${esc(num(total / 60))}</strong></td>` : '') + '</tr>';
      }
      h += '</tbody></table></div>';
    }
    h += '</div>';
    if (d.gv && d.week) {
      const w = d.week, gname = d.teachers.find((t: any) => t.id === d.gv)?.name ?? '';
      h += `<div class="dtlx-qldt-card" id="luoi-tuan"><h2>Lịch tuần của giáo viên</h2><form method="get" class="dtlx-revenue-filter"><input type="hidden" name="che_do" value="${esc(d.mode)}"><input type="hidden" name="ngay" value="${esc(d.date)}">`;
      h += d.admin ? `<div class="dtlx-qldt-field"><label for="dtlx-gv">Giáo viên</label><select name="gv" id="dtlx-gv" onchange="this.form.submit()">${d.teachers.map((t: any) => `<option value="${t.id}"${t.id === d.gv ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select></div>` : `<input type="hidden" name="gv" value="${d.gv}">`;
      h += `<div class="dtlx-qldt-field"><label for="dtlx-tuan">Chọn ngày trong tuần</label><input type="date" id="dtlx-tuan" name="tuan" value="${esc(d.monday)}" onchange="this.form.submit()"></div></form>`;
      h += `<p><a class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${link({ tuan: addDay(d.monday, -7) })}#luoi-tuan">← Tuần trước</a> <strong>${esc(gname + ' · ' + dm(d.monday) + ' – ' + dmy(w.days[6]))}</strong> <a class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${link({ tuan: addDay(d.monday, 7) })}#luoi-tuan">Tuần sau →</a> <a class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${link({ tuan: addDay(d.today, -dowOf(d.today)) })}#luoi-tuan">Tuần này</a></p>${LEGEND}`;
      h += agenda({ ...d, range: { [d.gv]: w.range }, off: { [d.gv]: w.off } }, [d.gv], w.days[0], w.days[6], true);
      h += `<div class="dtlx-qldt-table-wrap max-[768px]:!hidden"><table class="dtlx-qldt-table dtlx-load-grid dtlx-load-hour-grid"><thead><tr><th>Giờ</th>${(w.days as string[]).map((x, i) => `<th>${esc(DOW[i] + ' ' + dm(x))}</th>`).join('')}</tr></thead><tbody>`;
      for (let hr = d.hourStart; hr < d.hourEnd; hr++) {
        h += `<tr><th scope="row" class="dtlx-load-hour"><span>${hh(hr)}</span></th>`;
        for (const x of w.days as string[]) { const e = (w.cols[x] as any[]).find((y) => y.h === hr); if (e) h += cellHtml(e.cell, x, e.span); }
        h += '</tr>';
      }
      h += `<tr class="dtlx-load-hour-end"><th scope="row" class="dtlx-load-hour"><span>${hh(d.hourEnd)}</span></th><td colspan="7" aria-hidden="true"></td></tr></tbody></table></div></div>`;
    }
    return h + layoutEnd();
  },
};
