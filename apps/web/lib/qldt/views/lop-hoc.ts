/** Lớp học – port của views/lop-hoc.php (+ class_teacher_picker, flow_course_summary_html). */
import { dmy, esc, numberFormat, url } from '../html';
import { assetUrl } from '../assets';
import { Ctx, api, isAdmin, isOffice } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import type { View } from '../router';

const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const back = (msg: string, type: 'success' | 'error' = 'error', extra: Record<string, string | number> = {}) => redirect(url('lop-hoc', { ...extra, msg, type }));
const idOf = (c: Ctx) => Math.max(0, parseInt(c.q.get('id') ?? '0', 10) || 0);
const UNITS: Record<string, string> = { buoi: 'buổi', gio: 'giờ', km: 'km', ngay: 'ngày' };
/** number_format($v, 2, ',', '.') bỏ số 0 thừa. */
const n2 = (v: unknown) => { const s = (Math.round((Number(v) || 0) * 100) / 100).toFixed(2).replace('.', ','); const [i, f] = s.split(','); return (i.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + f).replace(/0+$/, '').replace(/,$/, ''); };
const amount = (r: any) => n2(r.so_luong) + (r.toi_da ? '–' + n2(r.toi_da) : '') + ' ' + (UNITS[r.don_vi] ?? r.don_vi) + (r.gio_kem ? ' · ' + n2(r.gio_kem) + ' giờ' : '');

function courseSummary(rows: any[] | null): string {
  if (!rows) return '<p>Chọn khóa học để xem nội dung phải học.</p>';
  if (!rows.length) return '<p>Khóa này chưa cấu hình nội dung học. Hãy vào Khóa học → tab Nội dung học để thêm.</p>';
  return '<div class="dtlx-qldt-table-wrap [background:#fff] [border-radius:10px] overflow-x-auto [box-shadow:0_2px_10px_rgba(13,43,107,.06)] [.dtlx-qldt-body_&]:max-w-[100%] [.dtlx-qldt-body_&]:mb-[20px] max-[768px]:[overflow:visible] max-[768px]:[background:transparent] max-[768px]:[box-shadow:none] max-[768px]:[border-radius:0] [&:has(>_.dtlx-qldt-doc-table)]:[overflow:visible] [&:has(>_.dtlx-qldt-doc-table)]:[border:0] [&:has(>_.dtlx-qldt-doc-table)]:[background:transparent]"><table class="dtlx-qldt-table"><thead><tr><th>Nội dung</th><th>Yêu cầu</th><th>Bắt buộc</th></tr></thead><tbody>' + rows.map((r) => `<tr><td>${esc(r.ten)}${(r.ap_dung_tu ?? []).length ? ` <small>(từ hạng ${esc((r.ap_dung_tu as string[]).join(', '))})</small>` : ''}</td><td>${esc(amount(r))}</td><td>${r.bat_buoc ? 'Có' : 'Không'}</td></tr>`).join('') + '</tbody></table></div>';
}

function picker(kind: 'lt' | 'th', label: string, f: any): string {
  const sel: number[] = [...new Set<number>([...(f.selected.lt as number[]), ...(f.selected.th as number[])])], def = Number(f.defaults.th) || Number(f.defaults.lt) || 0;   // một danh sách chung cho cả lý thuyết và thực hành
  let h = `<div class="dtlx-qldt-field" data-teacher-picker><label>${esc(label)}</label><input type="search" class="dtlx-teacher-search" placeholder="Tìm giáo viên…" aria-label="Tìm giáo viên"><div class="" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:8px 0 6px"><button type="button" class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" data-teacher-all="${kind}">Chọn tất cả giáo viên</button><button type="button" class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" data-teacher-none="${kind}">Bỏ chọn</button><strong class="!text-[13px]" data-teacher-count></strong></div><div class="![margin:0_0_8px] ![padding:8px_12px] ![border-radius:8px] ![background:#fff6e0] ![border:1px_solid_#f2dfae] !text-[#7a4a00] !text-[13px] ![line-height:1.5]" data-teacher-note hidden></div><div class="[border:1px_solid_#dfe5ef] rounded-[8px] max-h-[190px] [overflow:auto] [padding:4px_8px] [margin:6px_0]">`;
  for (const t of f.teachers as { id: number; fullName: string }[]) h += `<div class="dtlx-teacher-row flex justify-between items-center gap-[10px] [padding:4px_0] [border-bottom:1px_solid_#f1f3f8] last:[border-bottom:0] [&_label]:inline-flex [&_label]:items-center [&_label]:gap-[6px] [&_label]:[margin:0] [&_label]:font-medium [&_label]:[text-transform:none] [&_label]:[letter-spacing:0] [&_input]:[width:auto]" data-name="${esc(t.fullName)}"><label><input type="checkbox" name="gv_${kind}_ids[]" value="${t.id}"${sel.includes(t.id) ? " checked='checked'" : ''}> ${esc(t.fullName)}</label><label class="text-[#5b6577] text-[12px] !font-normal"><input type="radio" name="gv_${kind}_id" value="${t.id}"${def === t.id ? " checked='checked'" : ''}> mặc định</label></div>`;
  if (!f.teachers.length) h += '<p>Chưa có giáo viên.</p>';
  return h + '</div><small>Tick để gắn giáo viên vào lớp (thấy lớp và được xếp buổi). Không phân lý thuyết hay thực hành và không bắt buộc giáo viên nào cũng phải dạy: mỗi buổi học vẫn chọn giáo viên riêng. “Mặc định” là người tự điền khi xếp buổi. Nút “Chọn tất cả giáo viên” bỏ qua người đã nghỉ việc hoặc ngoài thời gian công tác.</small></div>';
}

async function formPage(c: Ctx, action: 'them' | 'sua', id: number): Promise<string | Response> {
  const r = await api<any>(c, action === 'sua' ? `/class-form/${id}` : '/class-form/new');
  if (r.status === 404) return layoutStart(c, 'lop-hoc', 'Lớp học') + flash(c) + '<p>Không tìm thấy lớp học.</p>' + layoutEnd();
  if (r.status >= 400) return back(r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', 'error');
  const f = r.data, v = f.values;
  const course = (f.courses as any[]).find((k) => k.id === Number(v.courseId));
  const map = Object.fromEntries((f.courses as any[]).map((k) => [k.id, { license: k.license, html: courseSummary(k.curriculum) }]));
  const courseOpts = `<option value="">— Chọn khóa —</option>` + (f.courses as any[]).map((k) => `<option value="${k.id}"${k.id === Number(v.courseId) ? " selected='selected'" : ''}>${esc(k.title)}</option>`).join('');
  const parts = (f.examParts as [string, string][]).map(([k, l]) => `<label><input type="checkbox" name="exam_parts[]" value="${esc(k)}" ${(v.parts as string[]).includes(k) ? "checked='checked'" : ''}> ${esc(l)}</label>`).join('');
  const json = JSON.stringify(map).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/'/g, '\\u0027');
  const cand = JSON.stringify(f.candidates ?? []).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/'/g, '\\u0027');
  const ownerOpts = (f.owners as any[]) ?? [], defaultOwner = Number(f.defaultOwner) || 0;
  const ownerNames = JSON.stringify(Object.fromEntries(ownerOpts.map((o) => [o.id, o.name]))).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/'/g, '\\u0027');
  const classNamesJson = JSON.stringify(f.classNames ?? []).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/'/g, '\\u0027');
  const branchOpts = (f.branchOptions as any[]) ?? [];
  const branchNames = JSON.stringify(Object.fromEntries(branchOpts.map((b: any) => [b.id, b.name]))).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/'/g, '\\u0027');
  let h = layoutStart(c, 'lop-hoc', 'Lớp học') + flash(c);
  h += `
    <div class="dtlx-qldt-card">
        <h2>${action === 'them' ? 'Thêm lớp học' : 'Sửa lớp học'}</h2>
        <link rel="stylesheet" href="${assetUrl('/legacy/inline/lop-hoc.css')}">
        <form method="post" class="dtlx-qldt-form" id="dtlx-class-form">
            <input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}">
            ${f.studentsOnly ? '<p class="description ![margin:0_0_10px]">Bạn chỉ xếp hoặc gỡ học viên của lớp này. Thông tin lớp (khóa học, giáo viên, ngày…) do quản trị viên sửa.</p>' : ''}
            <div class="${f.canAssign ? '' : ' one'} grid [grid-template-columns:minmax(0,1fr)_minmax(0,1fr)] gap-[28px] [align-items:start] [&.one]:[grid-template-columns:minmax(0,760px)] max-[1000px]:[grid-template-columns:minmax(0,1fr)]"><div class="cls-col">
            <div class="dtlx-qldt-field"><label>Khóa học *</label><select name="course_id">${courseOpts}</select><small>Hạng đào tạo và nội dung phải học của lớp lấy theo khóa này.</small></div>
            <div class="dtlx-qldt-field-row">
                <div class="dtlx-qldt-field"><label>Tên lớp *</label><input type="text" name="ten_lop" value="${esc(v.name)}" required placeholder="Tự đặt theo tháng khai giảng"><small>${action === 'them' ? 'Tự đặt theo tháng khai giảng (K1-11-2026…), bạn có thể sửa.' : ''}</small></div>
                <div class="dtlx-qldt-field"><label>Ngày khai giảng *</label><input type="date" name="ngay_khai_giang" value="${esc(v.start)}" required></div>
            </div>
            ${picker('th', 'Giáo viên của lớp (có thể nhiều người)', f)}
            <script>(function(){var box=document.querySelector('[data-teacher-picker]');if(!box)return;var map=${json};
var boxes=function(){return Array.prototype.slice.call(box.querySelectorAll('input[type="checkbox"][name^="gv_"]'));};
var cnt=box.querySelector('[data-teacher-count]'),note=box.querySelector('[data-teacher-note]'),allBtn=box.querySelector('[data-teacher-all]'),noneBtn=box.querySelector('[data-teacher-none]');
function upd(){var n=boxes().filter(function(c){return c.checked}).length;cnt.textContent='Đã chọn '+n+' / '+boxes().length;}
box.addEventListener('change',function(e){if(e.target.type==='checkbox')upd();});
noneBtn.addEventListener('click',function(){boxes().forEach(function(c){c.checked=false});note.hidden=true;upd();});
allBtn.addEventListener('click',function(){var course=document.querySelector('select[name="course_id"]'),dt=document.querySelector('input[name="ngay_khai_giang"]'),m=course?map[course.value]:null,lic=m?m.license:'';allBtn.disabled=true;
fetch('/api/class-form/eligible-teachers?kind='+allBtn.getAttribute('data-teacher-all')+'&license='+encodeURIComponent(lic)+'&date='+encodeURIComponent(dt?dt.value:''),{credentials:'same-origin'}).then(function(r){if(!r.ok)throw new Error('x');return r.json();}).then(function(d){var ok={};d.eligible.forEach(function(id){ok[id]=1;});boxes().forEach(function(c){c.checked=!!ok[Number(c.value)];});
if(d.skipped.length){note.hidden=false;note.textContent='Đã bỏ qua '+d.skipped.length+' giáo viên không còn làm việc: '+d.skipped.map(function(x){return x.name+' ('+x.reasons.join(' ').replace(/[.]$/,'')+')';}).join('; ')+'.';}else{note.hidden=true;}upd();}).catch(function(){note.hidden=false;note.textContent='Không kiểm tra được giáo viên phù hợp. Hãy thử lại.';}).then(function(){allBtn.disabled=false;});});
upd();})();</script>
            <details class="!mt-[10px] [margin:18px_0] [padding:0_16px] [border:1px_solid_#dfe5ef] [border-radius:10px] [background:#fafbfe] [&_>_summary]:cursor-pointer [&_>_summary]:[padding:14px_0] [&_>_summary]:font-bold [&_>_summary]:[color:#0d2b6b] [&[open]]:pb-[16px] [&_h3]:[margin:18px_0_8px] [&_h3]:[color:#0d2b6b] [&_h3]:[font-size:15px] [.dtlx-qldt-card&]:[padding-top:0] [.dtlx-qldt-card&]:[padding-bottom:0] [.dtlx-qldt-card&[open]]:pb-[20px] [.dtlx-qldt-card&_>_summary]:[padding:18px_0] [.dtlx-qldt-staff-form_>_form_>_&]:[grid-column:1_/_-1] [.dtlx-qldt-staff-form_>_form_>_&]:[margin:0]"><summary>Thông tin thêm: sĩ số, ngày kết thúc, trạng thái, nội dung học</summary>
            <div class="dtlx-qldt-field-row">
                <div class="dtlx-qldt-field"><label>Hạng đào tạo</label><input type="text" id="dtlx-class-license" readonly value="${esc(v.license)}" placeholder="Tự lấy theo khóa học"></div>
                <div class="dtlx-qldt-field"><label>Sĩ số tối đa</label><input type="number" name="si_so_toi_da" value="${esc(String(v.capacity || 30))}"></div>
            </div>
            <div class="dtlx-qldt-field-row">
                <div class="dtlx-qldt-field"><label>Ngày kết thúc (dự kiến)</label><input type="date" name="ngay_ket_thuc" value="${esc(v.end)}"></div>
                <div class="dtlx-qldt-field"><label>Sân tập / Bãi sát hạch</label><input name="san_tap" value="${esc(v.location)}"></div>
            </div>
            <div class="dtlx-qldt-field"><label>Trạng thái</label><select name="trang_thai">${['Đang mở', 'Đã kết thúc'].map((t) => `<option value="${t}" ${(v.status || 'Đang mở') === t ? "selected='selected'" : ''}>${t}</option>`).join('\n')}</select></div>
            <div class="dtlx-qldt-field"><label>Các phần sát hạch của chương trình</label>${parts}</div>
            <div class="dtlx-qldt-card" id="dtlx-class-curriculum">
                <h2>Nội dung phải học (theo khóa học)</h2>
                <div data-curriculum-summary>${courseSummary(course ? course.curriculum : null)}</div>
                ${['gio_lt', 'gio_th', 'gio_mp', 'km_th'].map((k) => `<input type="hidden" name="${k}" value="${esc(String(Number(v.req[k]) || 0))}">`).join('')}
                <p class="description">Muốn thay đổi nội dung, sửa ở Khóa học → tab Nội dung học. Mỗi học viên được chốt danh sách này khi đăng ký.</p>
            </div>
            </details>
            <script>(function(){var map=${json},sel=document.querySelector('select[name="course_id"]'),box=document.querySelector('[data-curriculum-summary]'),lic=document.getElementById('dtlx-class-license');if(!sel||!box)return;function up(){var m=map[sel.value];box.innerHTML=m?m.html:'<p>Chọn khóa học để xem nội dung phải học.</p>';if(lic)lic.value=m?m.license:'';}sel.addEventListener('change',up);up();})();</script>
            ${action === 'them' ? `<script>(function(){var names=${classNamesJson},input=document.querySelector('input[name="ten_lop"]'),date=document.querySelector('input[name="ngay_khai_giang"]'),dirty=!!(input&&input.value);if(!input||!date)return;
input.addEventListener('input',function(){dirty=true;});
function suggest(){if(dirty)return;var d=date.value;if(d.length!==10||d.charAt(4)!=='-'||d.charAt(7)!=='-')return;var yy=d.slice(0,4),mm=d.slice(5,7),n=1;names.forEach(function(x){var m=String(x).toUpperCase().split('-');if(m.length===3&&m[0].charAt(0)==='K'&&m[1]===mm&&m[2]===yy&&Number(m[0].slice(1))>0)n=Math.max(n,Number(m[0].slice(1))+1);});input.value='K'+n+'-'+mm+'-'+yy;}
date.addEventListener('change',suggest);suggest();})();</script>` : ''}
            </div>
            ${f.canAssign ? '<div class="cls-col [&_#dtlx-stu-list]:!max-h-[520px]">' : ''}
            ${f.canAssign ? `<div class="dtlx-qldt-field" id="dtlx-class-students"><label>Xếp học viên vào lớp (không bắt buộc)</label>
                <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:6px"><select id="dtlx-stu-branch" data-no-search aria-label="Lọc theo chi nhánh" style="width:auto;min-width:150px;max-width:200px;margin:0"><option value="all">Tất cả chi nhánh</option>${branchOpts.map((b) => `<option value="${b.id}">${esc(b.name)}</option>`).join('')}</select><select id="dtlx-stu-owner" data-no-search aria-label="Lọc theo người sắp lịch phụ trách" style="width:auto;min-width:170px;max-width:240px;margin:0"><option value="all">Tất cả người sắp lịch</option>${ownerOpts.map((o) => `<option value="${o.id}"${o.id === defaultOwner ? ' selected' : ''}>${esc(o.name)}${o.id === Number(c.me!.id) ? ' (tôi)' : ''}</option>`).join('')}<option value="none">Chưa phân công</option></select><input class="!max-w-[260px]" type="search" id="dtlx-stu-search" placeholder="Tìm theo tên, SĐT hoặc CCCD…" aria-label="Tìm học viên"><button type="button" class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" id="dtlx-stu-all">Chọn tất cả</button><button type="button" class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" id="dtlx-stu-none">Bỏ chọn</button><strong id="dtlx-stu-count">Đã chọn 0</strong></div>
                <link rel="stylesheet" href="${assetUrl('/legacy/inline/lop-hoc-2.css')}">
                <div id="dtlx-stu-list" style="max-height:260px;overflow:auto;border:1px solid #dfe3ee;border-radius:6px;padding:6px"></div>
                <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:8px"><button type="button" class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" id="dtlx-stu-more" hidden>Tải thêm 10 học viên</button><span class="!text-[#667085] !text-[13px]" id="dtlx-stu-shown"></span></div>
                <small>Chỉ hiện học viên cùng hạng, cùng khóa (hoặc chưa chọn khóa) và chưa có lớp. Chi nhánh và người sắp lịch chỉ để lọc cho dễ tìm; mặc định lọc theo người sắp lịch đang đăng nhập nếu là Sắp lịch. Học viên đang trong lớp hiện sẵn dấu tick: bỏ tick rồi bấm Lưu để gỡ khỏi lớp (không cần nhập lý do). Học viên đã có điểm danh trong lớp thì không gỡ được. Chuyển sang lớp khác thực hiện ở hồ sơ học viên.</small></div>` : ''}
            ${f.canAssign ? `<script>(function(){var all=${cand},map=${json},bnames=${branchNames},list=document.getElementById('dtlx-stu-list');if(!list)return;
var course=document.querySelector('select[name="course_id"]'),branch=document.getElementById('dtlx-stu-branch'),q=document.getElementById('dtlx-stu-search'),own=document.getElementById('dtlx-stu-owner'),cnt=document.getElementById('dtlx-stu-count'),more=document.getElementById('dtlx-stu-more'),shownEl=document.getElementById('dtlx-stu-shown'),allBtn=document.getElementById('dtlx-stu-all'),STEP=10,limit=STEP,matching=[],picked={},removed={};
function norm(s){return String(s||'').toLowerCase();}
function ov(){return own?own.value:'all';}
function bv(){return branch?branch.value:'all';}
function filter(){var m=map[course.value],lic=m?m.license:'',t=norm(q.value);matching=[];if(!lic)return false;
all.forEach(function(s){var ok=s.inClass||(s.license===lic&&(!s.course||s.course===Number(course.value))&&(bv()==='all'||s.branch===Number(bv())));if(!ok)return;if(!s.inClass&&ov()!=='all'&&(ov()==='none'?!!s.owner:s.owner!==Number(ov())))return;if(t&&norm(s.name).indexOf(t)<0&&norm(s.phone).indexOf(t)<0&&norm(s.cccd).indexOf(t)<0)return;matching.push(s);});return true;}
function foot(total){var shown=Math.min(limit,total);more.hidden=shown>=total;more.textContent='Tải thêm '+STEP+' học viên';shownEl.textContent=total?('Đang hiện '+shown+' / '+total):'';allBtn.textContent='Chọn tất cả ('+total+')';}
function count(){var n=Object.keys(picked).filter(function(k){return picked[k]}).length,r=Object.keys(removed).filter(function(k){return removed[k]}).length;cnt.textContent='Đã chọn '+n+(r?' · Sẽ gỡ '+r:'');}
function render(){var has=filter();list.innerHTML='';
if(!has){list.innerHTML='<p>Chọn khóa học để xem học viên phù hợp.</p>';foot(0);count();return;}
matching.slice(0,limit).forEach(function(s){var l=document.createElement('label');l.style.display='block';var i=document.createElement('input');i.type='checkbox';i.name='hoc_vien_ids[]';i.value=s.id;i.dataset.id=s.id;if(s.inClass){i.checked=!removed[s.id];if(s.locked){i.checked=true;i.disabled=true;i.title='Đã có điểm danh trong lớp, không gỡ được';}}else{i.checked=!!picked[s.id];}
i.addEventListener('change',function(){if(s.inClass){removed[s.id]=!i.checked;}else{picked[s.id]=i.checked;}count();});l.appendChild(i);var nm=document.createElement('strong');nm.textContent=' '+s.name;l.appendChild(nm);function badge(cls,txt,title){var b=document.createElement('span');b.className='dtlx-sb '+cls;b.textContent=txt;b.title=title;l.appendChild(b);}if(s.phone)badge('dtlx-sb-phone',s.phone,'Số điện thoại');if(s.cccd)badge('dtlx-sb-cccd',s.cccd,'Số CCCD');if(bnames[s.branch])badge('dtlx-sb-branch',bnames[s.branch],'Chi nhánh');if(s.inClass){var d=document.createElement('em');d.textContent=s.locked?' (đã trong lớp, đã có điểm danh nên không gỡ được)':' (đang trong lớp, bỏ tick rồi Lưu để gỡ)';l.appendChild(d);}list.appendChild(l);});
if(!matching.length)list.innerHTML='<p>Không có học viên phù hợp (cùng hạng, cùng khóa, chưa có lớp'+(ov()!=='all'||bv()!=='all'?', theo bộ lọc đang chọn. Thử chọn "Tất cả"':'')+').</p>';
foot(matching.length);count();}
function setAll(v){matching.forEach(function(s){if(!s.inClass)picked[s.id]=v;});render();}
document.getElementById('dtlx-stu-all').addEventListener('click',function(){setAll(true)});document.getElementById('dtlx-stu-none').addEventListener('click',function(){setAll(false)});
more.addEventListener('click',function(){limit+=STEP;render();});
course.addEventListener('change',function(){picked={};limit=STEP;render();});if(branch)branch.addEventListener('change',function(){limit=STEP;render();});if(own)own.addEventListener('change',function(){limit=STEP;render();});q.addEventListener('input',function(){limit=STEP;render();});render();
document.getElementById('dtlx-class-form').addEventListener('submit',function(e){var gr=Object.keys(removed).filter(function(k){return removed[k]});var cf=e.target;if(gr.length&&cf.dataset.dtlxOk!=='1'){e.preventDefault();window.dtlxDialog.confirm('Gỡ '+gr.length+' học viên khỏi lớp? Các học viên này sẽ không còn thuộc lớp nào. Việc này không ảnh hưởng điểm danh cũ (học viên đã có điểm danh không gỡ được).',{title:'Gỡ học viên khỏi lớp',confirmText:'Gỡ học viên'}).then(function(ok){if(!ok)return;cf.dataset.dtlxOk='1';cf.requestSubmit(e.submitter||undefined);});return;}gr.forEach(function(k){var g=document.createElement('input');g.type='hidden';g.name='go_hoc_vien_ids[]';g.value=k;list.appendChild(g);});Object.keys(picked).forEach(function(k){if(picked[k]&&!list.querySelector('input[data-id="'+k+'"]')){var h=document.createElement('input');h.type='hidden';h.name='hoc_vien_ids[]';h.value=k;list.appendChild(h);}});});})();</script>` : ''}
            ${f.canAssign ? '</div>' : ''}
            </div>
            ${f.studentsOnly ? `<script>(function(){var col=document.querySelector('#dtlx-class-form .cls-col');if(!col)return;col.querySelectorAll('input,select,textarea,button').forEach(function(el){el.disabled=true;});})();</script>` : ''}
            <div class="dtlx-qldt-form-actions">
                <button type="submit" class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Lưu</button>
                <a href="${esc(url('lop-hoc'))}" class="dtlx-qldt-btn inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]">Huỷ</a>
            </div>
        </form>
    </div>
`;
  return h + layoutEnd();
}

async function listPage(c: Ctx): Promise<string | Response> {
  const search = (c.q.get('s') ?? '').trim();
  const r = await api<any>(c, '/class-form', { query: { s: search, paged: c.q.get('paged') ?? '1' } });
  if (r.status >= 400) return back(r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', 'error');
  const d = r.data, admin = d.isAdmin, canCreate = !!d.canCreate;
  let h = layoutStart(c, 'lop-hoc', 'Lớp học') + flash(c);
  h += `
    <div class="max-[640px]:[.dtlx-qldt-body_&]:gap-[10px] max-[640px]:[.dtlx-qldt-body_&_>_span]:[flex:1_1_auto] flex justify-between items-center mb-[18px] gap-[12px] flex-wrap max-[560px]:items-stretch max-[560px]:[&_.dtlx-qldt-btn]:justify-center [.dtlx-qldt-body_&]:justify-end [.dtlx-qldt-body_&]:items-center [.dtlx-qldt-body_&]:gap-[12px] [.dtlx-qldt-body_&_>_span]:[margin-right:auto] [.dtlx-qldt-body_&_>_span]:[font-size:13px] [.dtlx-qldt-body_&_>_span]:[color:#64748b] [&_.dtlx-ss]:inline-block [&_.dtlx-ss]:[width:auto] [&_.dtlx-ss]:min-w-[170px] [&_form]:items-center">
        <form method="get" class="dtlx-qldt-inline-filter max-[640px]:[.dtlx-qldt-body_&_>_:is(button,_.dtlx-qldt-btn)]:[grid-column:1_/_-1] max-[640px]:[.dtlx-qldt-body_&_>_:is(button,_.dtlx-qldt-btn)]:justify-center max-[640px]:[.dtlx-qldt-body_&_>_:is(button,_.dtlx-qldt-btn)]:text-center max-[640px]:[.dtlx-qldt-body_&_>_:is(button,_.dtlx-qldt-btn)]:[margin:0] flex items-center gap-[8px] max-[560px]:w-[100%] [.dtlx-qldt-body_&]:flex [.dtlx-qldt-body_&]:flex-wrap [.dtlx-qldt-body_&]:items-center [.dtlx-qldt-body_&]:gap-[10px] [.dtlx-qldt-body_&]:[min-width:0] [.dtlx-qldt-body_&]:[margin:0_auto_0_0] [.dtlx-qldt-body_&]:[flex:1_1_auto] max-[600px]:[.dtlx-qldt-body_&]:w-[100%] [&_.dtlx-ss]:inline-block [&_.dtlx-ss]:[width:auto] [&_.dtlx-ss]:min-w-[170px]">
            <input type="hidden" name="dtlx_qldt" value="lop-hoc">
            <input type="text" name="s" value="${esc(search)}" placeholder="Tìm theo tên lớp...">
            <button class="dtlx-qldt-btn inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Tìm</button>
            ${search ? `<a class="dtlx-qldt-btn inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url('lop-hoc'))}">Xoá lọc</a>` : ''}
        </form>
        <span>${numberFormat(d.total)} lớp</span>
        ${canCreate ? `<a href="${esc(url('lop-hoc', { action: 'them' }))}" class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]">+ Thêm lớp học</a>` : ''}
    </div>
    <div class="dtlx-qldt-table-wrap [background:#fff] [border-radius:10px] overflow-x-auto [box-shadow:0_2px_10px_rgba(13,43,107,.06)] [.dtlx-qldt-body_&]:max-w-[100%] [.dtlx-qldt-body_&]:mb-[20px] max-[768px]:[overflow:visible] max-[768px]:[background:transparent] max-[768px]:[box-shadow:none] max-[768px]:[border-radius:0] [&:has(>_.dtlx-qldt-doc-table)]:[overflow:visible] [&:has(>_.dtlx-qldt-doc-table)]:[border:0] [&:has(>_.dtlx-qldt-doc-table)]:[background:transparent]">
        <table class="dtlx-qldt-table">
            <thead>
                <tr>
                    <th>Tên lớp</th>
                    <th>Hạng</th>
                    <th>Giáo viên</th>
                    <th>Sĩ số</th>
                    <th>Khai giảng</th>
                    <th>Trạng thái</th>
                    <th></th>
                </tr>
            </thead>
            <tbody>
`;
  for (const k of d.rows as any[]) {
    h += `<tr>
                            <td>${esc(k.name)}</td>
                            <td>${esc(k.license)}</td>
                            <td>${esc(k.teachers)}</td>
                            <td>${k.students} / ${k.capacity}</td>
                            <td>${esc(k.start ? dmy(k.start) : '—')}</td>
                            <td><span class="${k.status === 'Đang mở' ? 'dtlx-qldt-badge-blue' : 'dtlx-qldt-badge-gray'} [details.dtlx-sec>summary_&]:font-normal [.dtlx-qldt-body_&]:[font-size:var(--fs-small)] inline-block [padding:3px_10px] [border-radius:999px] [font-size:11px] font-bold">${esc(k.status)}</span></td>
                            <td class="dtlx-qldt-row-actions">${k.canEdit ? `<a href="${esc(url('lop-hoc', { action: 'sua', id: k.id }))}" class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]">Sửa</a>` : ''}${admin ? `<a href="${esc(url('lop-hoc', { action: 'xoa', id: k.id, confirm: c.me!.csrf }))}" class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#e0a09d] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#b32d2e] [min-height:34px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#b32d2e] hover:bg-[#b32d2e] hover:text-[#fff] active:border-[#8f2223] active:bg-[#8f2223] active:text-[#fff] focus-visible:border-[#b32d2e] focus-visible:[border-radius:4px] focus-visible:bg-[#b32d2e] focus-visible:text-[#fff] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" data-dtlx-confirm="Xoá lớp học này?" data-dtlx-confirm-title="Xác nhận xóa lớp học" data-dtlx-confirm-button="Xóa lớp học">Xoá</a>` : ''}</td>
                        </tr>`;
  }
  if (!d.rows.length) h += `<tr><td colspan="7" class="[.dtlx-qldt-body_&]:[color:#4b5565] max-[640px]:[.dtlx-qldt-body_table.dtlx-qldt-table[data-cards]_tbody_td&]:block max-[640px]:[.dtlx-qldt-body_table.dtlx-qldt-table[data-cards]_tbody_td&]:text-center max-[640px]:[.dtlx-qldt-body_table.dtlx-qldt-table[data-cards]_tbody_td&::before]:hidden [padding:30px] text-center [color:#999] max-[768px]:[table.dtlx-qldt-table.dtlx-cards_td&]:block max-[768px]:[table.dtlx-qldt-table.dtlx-cards_td&]:text-center max-[768px]:[table.dtlx-qldt-table.dtlx-cards_td&::before]:hidden">${search ? 'Không tìm thấy lớp phù hợp.' : 'Chưa có lớp học nào.'}</td></tr>`;
  h += '</tbody></table></div>';
  if (d.total > d.perPage) h += '<div class="dtlx-qldt-pagination">' + Array.from({ length: Math.ceil(d.total / d.perPage) }, (_, i) => `<a class="${i + 1 === d.page ? 'is-active' : ''}" href="${esc(url('lop-hoc', { s: search, paged: i + 1 }))}">${i + 1}</a>`).join('') + '</div>';
  return h + layoutEnd();
}

export const view: View = {
  async get(c) {
    const action = (c.q.get('action') ?? 'danh-sach').toLowerCase().replace(/[^a-z0-9_-]/g, '');
    const id = idOf(c);
    if ((action === 'xoa' && !isAdmin(c.me)) || (action === 'them' && !isOffice(c.me))) return redirect(url('dashboard', { msg: action === 'them' ? 'Chỉ quản trị viên hoặc Sắp lịch được thêm lớp.' : 'Chỉ quản trị viên được thực hiện thao tác này.', type: 'error' }));
    if (action === 'xoa' && id) {
      if (c.q.get('confirm') !== c.me!.csrf) return listPage(c);
      const r = await api<any>(c, `/class-form/${id}/delete`, { body: {} });
      return r.status < 400 ? back(r.data.message, 'success') : back(r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.');
    }
    if (action === 'them' || action === 'sua') return formPage(c, action, id);
    return listPage(c);
  },

  async post(c, form) {
    const action = (c.q.get('action') ?? '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
    const id = idOf(c);
    if (!['them', 'sua'].includes(action)) return back('Biểu mẫu cũ đã hết hạn. Vui lòng tải lại trang.');
    const b: Record<string, any> = {};
    for (const [k, v] of form.entries()) {
      if (k === 'dtlx_qldt_csrf') continue;
      if (k.endsWith('[]')) (b[k.slice(0, -2)] ??= []).push(String(v)); else b[k] = String(v);
    }
    const r = await api<any>(c, action === 'sua' ? `/class-form/${id}/save` : '/class-form/save', { body: b });
    if (r.status < 400) return back(r.data.message, 'success');
    const msg = r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.';
    // Lỗi tên lớp quay lại form (như bản gốc); các lỗi khác về danh sách.
    return msg === 'Vui lòng nhập Tên lớp.' ? back(msg, 'error', { action, id }) : back(msg, 'error');
  },
};
