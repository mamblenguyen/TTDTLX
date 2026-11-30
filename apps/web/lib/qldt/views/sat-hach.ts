/** Kỳ thi sát hạch chính thức – port của views/sat-hach.php. */
import { esc, url } from '../html';
import { Ctx, api, apiForm } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import { bizField, bizTable } from './biz';
import type { View } from '../router';

const SLUG = 'sat-hach';
const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const head = (c: Ctx) => layoutStart(c, SLUG, 'Kỳ thi sát hạch chính thức') + flash(c);
const hidden = (c: Ctx, token: string, action: string) => `<input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}"><input type="hidden" name="operation_token" value="${esc(token)}"><input type="hidden" name="business_action" value="${action}">`;

export const view: View = {
  async get(c) {
    const action = c.q.get('action') ?? 'danh-sach', id = parseInt(c.q.get('id') ?? '0', 10) || 0;
    if (action === 'them-dot') {
      const r = await api<any>(c, '/sat-hach/form');
      if (r.status >= 400) return redirect(url('dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }));
      let h = head(c) + `<div class="dtlx-qldt-card"><h2>Tạo đợt sát hạch</h2><form method="post" class="dtlx-qldt-form">${hidden(c, r.data.token, 'exam_create')}`;
      h += bizField('ngay_thi', { label: 'Ngày thi', type: 'date', required: true }) + bizField('dia_diem', { label: 'Địa điểm', type: 'text', required: true });
      h += '<div class="dtlx-qldt-field"><label>Học viên dự thi</label>' + (r.data.students as any[]).map((s) => `<label><input type="checkbox" name="hoc_vien_ids[]" value="${s.id}"> ${esc(s.name)}</label>`).join('') + '</div><p>Học viên phải đủ điều kiện; các chương trình có phần thi khác nhau cần đợt riêng.</p><button class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Tạo đợt</button></form></div>';
      return h + layoutEnd();
    }
    if (action === 'ket-qua' && id) {
      const r = await api<any>(c, `/sat-hach/results-form/${id}`);
      if (r.status >= 400) return head(c) + '<p>Không tìm thấy đợt thi.</p>' + layoutEnd();
      const d = r.data;
      let h = head(c) + `<div class="dtlx-qldt-card"><h2>Nhập kết quả — ${esc(d.title)}</h2><form method="post" enctype="multipart/form-data" class="dtlx-qldt-form">${hidden(c, d.token, 'exam_results')}<input type="hidden" name="exam_id" value="${id}">`;
      for (const s of d.students as any[]) {
        h += `<h3>${esc(s.name)}</h3>` + bizField(`ket_qua[${s.id}][lan_thi]`, { label: 'Lần thi', type: 'number', required: true, value: '1' }) + bizField(`ket_qua[${s.id}][candidate_no]`, { label: 'Số báo danh' });
        for (const [p, label] of d.parts as [string, string][]) h += bizField(`ket_qua[${s.id}][${p}]`, { label, type: 'select', required: true, options: [['', '— Chưa chấm —'], ['dat', 'Đạt'], ['khong_dat', 'Không đạt'], ['vang', 'Vắng']] }) + bizField(`ket_qua[${s.id}][scores][${p}]`, { label: `Điểm ${label} (nếu có)`, type: 'number' });
        h += bizField(`evidence_${s.id}`, { label: 'Biên bản / file kết quả', type: 'file' });
      }
      return h + '<p>Kết quả đã ghi không bị ghi đè. Chỉ chọn số lần thi chưa ghi trong đợt này.</p><button class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Lưu kết quả</button></form></div>' + layoutEnd();
    }
    const r = await api<any[]>(c, '/sat-hach');
    if (r.status >= 400) return redirect(url('dashboard', { msg: (r.data as any)?.message || 'Bạn không có quyền.', type: 'error' }));
    let h = head(c) + `<div class="max-[640px]:[.dtlx-qldt-body_&]:gap-[10px] max-[640px]:[.dtlx-qldt-body_&_>_span]:[flex:1_1_auto] flex justify-between items-center mb-[18px] gap-[12px] flex-wrap max-[560px]:items-stretch max-[560px]:[&_.dtlx-qldt-btn]:justify-center [.dtlx-qldt-body_&]:justify-end [.dtlx-qldt-body_&]:items-center [.dtlx-qldt-body_&]:gap-[12px] [.dtlx-qldt-body_&_>_span]:[margin-right:auto] [.dtlx-qldt-body_&_>_span]:[font-size:13px] [.dtlx-qldt-body_&_>_span]:[color:#64748b] [&_.dtlx-ss]:inline-block [&_.dtlx-ss]:[width:auto] [&_.dtlx-ss]:min-w-[170px] [&_form]:items-center"><span>Đợt thi chính thức, giữ lịch sử từng lần.</span><a class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url(SLUG, { action: 'them-dot' }))}">+ Tạo đợt sát hạch</a></div>`;
    for (const e of r.data) {
      h += `<div class="dtlx-qldt-card"><h2>${esc(e.title)}</h2><a class="dtlx-qldt-btn inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url(SLUG, { action: 'ket-qua', id: e.id }))}">Nhập kết quả</a>`;
      for (const x of e.results) if (x.file) h += `<p><a href="${esc(url('tep-ho-so', { id: x.file }))}">File kết quả ${esc(x.student)} lần ${x.attempt}</a></p>`;
      h += bizTable(['Học viên', 'Lần', 'Số báo danh', 'Kết quả từng phần', 'Chung'], e.results.map((x: any) => [x.student, x.attempt, x.candidate, x.summary, x.overall])) + '</div>';
    }
    return h + layoutEnd();
  },

  async post(c, form) {
    const act = String(form.get('business_action') ?? ''), back = act === 'exam_results' ? url(SLUG) : url(SLUG);
    const fd = new FormData();
    for (const [k, v] of form.entries()) { if (k === 'dtlx_qldt_csrf' || k === 'business_action') continue; if (k === 'hoc_vien_ids[]') fd.append('hoc_vien_ids[]', v as any); else fd.append(k, v as any); }
    if (act === 'exam_create') {
      const body: Record<string, any> = { hoc_vien_ids: form.getAll('hoc_vien_ids[]').map(String) };
      for (const [k, v] of form.entries()) if (typeof v === 'string' && !['dtlx_qldt_csrf', 'business_action', 'hoc_vien_ids[]'].includes(k)) body[k] = v;
      const r = await api<any>(c, '/sat-hach/create', { body });
      return redirect(url(SLUG, r.status < 400 ? { msg: 'Đã lưu nghiệp vụ.', type: 'success' } : { action: 'them-dot', msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
    }
    if (act === 'exam_results') {
      const r = await apiForm<any>(c, '/sat-hach/results', fd);
      return redirect(r.status < 400 ? url(SLUG, { msg: 'Đã lưu nghiệp vụ.', type: 'success' }) : url(SLUG, { action: 'ket-qua', id: String(form.get('exam_id') ?? ''), msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
    }
    return redirect(url(SLUG, { msg: 'Biểu mẫu cũ đã hết hạn. Tải lại trang trước khi lưu.', type: 'error' })) ?? back;
  },
};
