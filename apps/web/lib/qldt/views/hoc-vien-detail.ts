/** Trang chi tiết học viên (views/student-detail.php + legal_render_student) và in đơn Phụ lục X / bản khai Phụ lục XI (legal_render_form). */
import { dmy, esc, numberFormat, url } from '../html';
import { assetUrl } from '../assets';
import { isHiddenPage } from '../../menu-data';
import { Ctx, api, coQuyenModule, isOffice, isScheduler } from '../session';
import { bizTable } from './biz';
import { officeCard } from './ly-thuyet';
import { EXTRA_FEE_TYPES } from './extra-fees';
import { renderDocuments } from './hoc-vien-docs';

const LEGAL_RULES_SINCE = '2026-10-17';
const badgeOf = (ok: boolean, blocking: boolean) => (ok ? 'green' : blocking ? 'red' : 'gray');

interface Detail {
  id: number; name: string; code: string; status: string; className: string; approver: string; approvedAt: string;
  meta: Record<string, string>; checklist: Record<string, boolean>; items: { group: 'hoc' | 'thi'; label: string; ok: boolean; note: string; blocking: boolean }[]; isNew: boolean; upgrade: boolean;
  events: { at: string; actor: string; reason: string; lines: string[] }[]; documents: any[]; operationToken: string; fees: any; curriculum: any;
}

/** Biến một thẻ `.dtlx-qldt-card` (có <h2>) thành mục thu gọn <details>: tiêu đề + chip tóm tắt, nội dung chỉ mở khi bấm. Không còn class card nên JS "form workspace" của bản gốc không cắt thẻ này thành nút. */
export function fold(html: string, chip = '', open = false): string {
  const m = /^\s*<div class="dtlx-qldt-card"([^>]*)><h2>([\s\S]*?)<\/h2>([\s\S]*)<\/div>\s*$/.exec(html);
  if (!m) return html;
  return `<details class="dtlx-sec [details&]:[background:#fff] [details&]:[border-radius:10px] [details&]:[box-shadow:0_2px_10px_rgba(13,43,107,.06)] [details&]:mb-[8px] [details&>summary]:cursor-pointer [details&>summary]:[list-style:none] [details&>summary]:flex [details&>summary]:gap-[10px] [details&>summary]:items-center [details&>summary]:flex-wrap [details&>summary]:[padding:10px_16px] [details&>summary]:font-bold [details&>summary]:[font-size:14px] [details&>summary::-webkit-details-marker]:hidden [details&[open]>summary::before]:[transform:rotate(90deg)]"${m[1]}${open ? ' open' : ''}><summary><span class="">${m[2]}</span>${chip}</summary><div class="[padding:0_16px_14px] [&>p]:[margin:6px_0] [&>p]:[font-size:13px] [&_h3]:[font-size:14px] [&_h3]:[margin:12px_0_6px] [@mediaprint]:[details.dtlx-sec:not([open])>&]:block">${m[3]}</div></details>\n`;
}
export const chip = (text: string, tone: 'green' | 'red' | 'gray' | 'blue' = 'gray') => `<span class="dtlx-qldt-badge-${tone} [details.dtlx-sec>summary_&]:font-normal [.dtlx-qldt-body_&]:[font-size:var(--fs-small)] inline-block [padding:3px_10px] [border-radius:999px] [font-size:11px] font-bold">${esc(text)}</span>`;

export const DETAIL_CSS = `<link rel="stylesheet" href="${assetUrl('/legacy/inline/hoc-vien-detail.css')}">`;

export async function detail(c: Ctx, id: number): Promise<string | null> {
  const r = await api<Detail>(c, `/students/${id}/detail`);
  if (r.status !== 200) return null;
  const d = r.data, m = d.meta;
  const cell = (label: string, v: unknown, wide = false) => `<div${wide ? ' class="wide"' : ''}><small>${esc(label)}</small><span>${esc(v === undefined || v === null || String(v) === '' ? '—' : String(v))}</span></div>`;
  const checkOk = Object.values(d.checklist).filter(Boolean).length, checkAll = Object.keys(d.checklist).length;
  const lacking = d.items.filter((it) => !it.ok), blocking = lacking.filter((it) => it.blocking).length;
  const showFees = !isScheduler(c.me);
  const f = d.fees, debt = showFees ? Math.max(0, f.total - f.paid) : 0, overdue = showFees ? (f.schedule as any[]).reduce((a, r2) => a + (r2.overdue ? r2.remaining : 0), 0) : 0;
  const statusTone = d.status === 'Đang học' ? 'blue' : ['Đã thi đạt', 'Đã cấp GPLX'].includes(d.status) ? 'green' : 'gray';
  let h = DETAIL_CSS;
  h += `<div class="flex gap-[14px] items-center flex-wrap [background:#fff] [border-radius:10px] [padding:12px_16px] [box-shadow:0_2px_10px_rgba(13,43,107,.06)] mb-[10px]"><div class="w-[46px] h-[46px] [border-radius:50%] [background:#0d2b6b] [color:#fff] grid [place-items:center] font-bold [font-size:20px] [flex:none]">${esc([...d.name][0] ?? '')}</div><div class="[flex:1] min-w-[200px] [&_h2]:[margin:0] [&_h2]:[font-size:18px] [&_h2]:[line-height:1.2]"><h2>${esc(d.name)}</h2><div class="[color:#667] [font-size:13px] mt-[2px] flex gap-[6px] flex-wrap items-center"><span>${esc(d.code || '')}</span>${chip(d.status || 'Chưa xác định', statusTone)}<span>· ${d.className ? 'Lớp ' + esc(d.className) : 'Chưa xếp lớp'}</span>${m.chi_nhanh ? `<span>· ${esc(m.chi_nhanh)}</span>` : ''}${m.hang_dang_ky ? `<span>· Hạng ${esc(m.hang_dang_ky)}</span>` : ''}</div></div>
<div class="dtlx-no-print" style="display:flex;gap:8px;flex-wrap:wrap"><a class="dtlx-qldt-btn inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url('hoc-vien'))}">← Danh sách học viên</a>${isOffice(c.me) ? `<a class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url('hoc-vien', { action: 'sua', id }))}">Sửa hồ sơ</a>` : ''}</div></div>
<div class="flex gap-[8px] flex-wrap mb-[10px]"><div class="${checkOk === checkAll ? 'ok' : 'bad'} [flex:1] min-w-[130px] [background:#fff] [border-radius:8px] [padding:7px_12px] [box-shadow:0_1px_6px_rgba(13,43,107,.06)] [font-size:12px] [color:#667] [&_b]:block [&_b]:[font-size:15px] [&_b]:[color:#111] [&.bad_b]:[color:#b32d2e] [&.ok_b]:[color:#1d6b3a]">Hồ sơ tiếp nhận<b>${checkOk}/${checkAll} đạt</b></div><div class="${blocking ? 'bad' : 'ok'} [flex:1] min-w-[130px] [background:#fff] [border-radius:8px] [padding:7px_12px] [box-shadow:0_1px_6px_rgba(13,43,107,.06)] [font-size:12px] [color:#667] [&_b]:block [&_b]:[font-size:15px] [&_b]:[color:#111] [&.bad_b]:[color:#b32d2e] [&.ok_b]:[color:#1d6b3a]">Theo quy định<b>${lacking.length ? lacking.length + ' mục cần bổ sung' : 'Đủ'}</b></div>`;
  if (showFees) h += `<div class="[flex:1] min-w-[130px] [background:#fff] [border-radius:8px] [padding:7px_12px] [box-shadow:0_1px_6px_rgba(13,43,107,.06)] [font-size:12px] [color:#667] [&_b]:block [&_b]:[font-size:15px] [&_b]:[color:#111] [&.bad_b]:[color:#b32d2e] [&.ok_b]:[color:#1d6b3a]">Tổng học phí<b>${numberFormat(f.total)} đ</b></div><div class="ok [flex:1] min-w-[130px] [background:#fff] [border-radius:8px] [padding:7px_12px] [box-shadow:0_1px_6px_rgba(13,43,107,.06)] [font-size:12px] [color:#667] [&_b]:block [&_b]:[font-size:15px] [&_b]:[color:#111] [&.bad_b]:[color:#b32d2e] [&.ok_b]:[color:#1d6b3a]">Đã đóng<b>${numberFormat(f.paid)} đ</b></div><div class="${debt > 0 ? 'bad' : 'ok'} [flex:1] min-w-[130px] [background:#fff] [border-radius:8px] [padding:7px_12px] [box-shadow:0_1px_6px_rgba(13,43,107,.06)] [font-size:12px] [color:#667] [&_b]:block [&_b]:[font-size:15px] [&_b]:[color:#111] [&.bad_b]:[color:#b32d2e] [&.ok_b]:[color:#1d6b3a]">Còn phải đóng<b>${numberFormat(debt)} đ</b>${overdue > 0 ? `<span class="!text-[#b32d2e]">Quá hạn ${numberFormat(overdue)} đ</span>` : ''}</div>`;
  h += '</div>';
  h += `<div class="[background:#fff] [border-radius:10px] [padding:10px_16px_12px] [box-shadow:0_2px_10px_rgba(13,43,107,.06)] mb-[10px] grid [grid-template-columns:repeat(auto-fill,minmax(200px,1fr))] [gap:8px_18px] [&_div]:[min-width:0] [&_small]:block [&_small]:[color:#889] [&_small]:[font-size:11px] [&_small]:uppercase [&_small]:[letter-spacing:.02em] [&_span]:[font-size:13px] [&_span]:[word-break:break-word] [&_.wide]:[grid-column:1/-1]">${cell('CCCD', m.cccd)}${cell('Ngày sinh', m.ngay_sinh)}${cell('Giới tính', m.gioi_tinh)}${cell('Điện thoại', m.sdt)}${cell('Thư điện tử', m.email)}${cell('Hạng đăng ký', m.hang_dang_ky)}${cell('Chi nhánh', m.chi_nhanh)}${cell('Lớp hiện tại', d.className || 'Chưa xếp lớp')}${cell('Nguồn tuyển sinh', m.source)}${cell('Giấy khám sức khỏe', [m.gks_so, m.gks_han ? 'hạn ' + dmy(m.gks_han) : ''].filter(Boolean).join(' · '))}${cell('GPLX', [m.gplx_so, m.gplx_ngay_cap ? 'cấp ' + dmy(m.gplx_ngay_cap) : ''].filter(Boolean).join(' · '))}${cell('Duyệt hồ sơ', [d.approver, d.approvedAt].filter(Boolean).join(' · ') || 'Chưa ghi nhận')}${cell('Địa chỉ', m.dia_chi, true)}${m.ghi_chu ? cell('Ghi chú', m.ghi_chu, true) : ''}</div>`;
  // Kiểm tra hồ sơ tiếp nhận: dạng chip thay cho bảng
  h += fold(`<div class="dtlx-qldt-card"><h2>Kiểm tra hồ sơ tiếp nhận</h2><p>Kiểm tra thông tin tiếp nhận; điều kiện đào tạo và dự thi theo dõi ở mục tiến độ.</p><div class="flex flex-wrap gap-[6px] mt-[4px]">${Object.entries(d.checklist).map(([label, ok]) => `<span class="dtlx-qldt-badge-${ok ? 'green' : 'red'} [details.dtlx-sec>summary_&]:font-normal [.dtlx-qldt-body_&]:[font-size:var(--fs-small)] inline-block [padding:3px_10px] [border-radius:999px] [font-size:11px] font-bold">${ok ? '✓' : '✗'} ${esc(label)}</span>`).join('')}</div></div>`, chip(`${checkOk}/${checkAll}`, checkOk === checkAll ? 'green' : 'red'));
  h += fold(renderDocuments(c, d.documents, d.operationToken), chip(`${d.documents.length} loại`));
  let legal = `<div class="dtlx-qldt-card"><h2>Hồ sơ theo quy định hiện hành</h2><p>Theo Điều 13–14 Thông tư 14/2025/TT-BXD (sửa đổi bởi Thông tư 17/2026/TT-BXD), hồ sơ dự sát hạch theo Thông tư 108/2026/TT-BCA và Điều 59–60 Luật TTATGT đường bộ.${d.isNew ? '' : ' <strong>Hồ sơ tiếp nhận trước ' + esc(dmy(LEGAL_RULES_SINCE)) + ': mục thiếu chỉ cảnh báo, không chặn.</strong>'}</p><div class="dtlx-qldt-table-wrap [background:#fff] [border-radius:10px] overflow-x-auto [box-shadow:0_2px_10px_rgba(13,43,107,.06)] [.dtlx-qldt-body_&]:max-w-[100%] [.dtlx-qldt-body_&]:mb-[20px] max-[768px]:[overflow:visible] max-[768px]:[background:transparent] max-[768px]:[box-shadow:none] max-[768px]:[border-radius:0] [&:has(>_.dtlx-qldt-doc-table)]:[overflow:visible] [&:has(>_.dtlx-qldt-doc-table)]:[border:0] [&:has(>_.dtlx-qldt-doc-table)]:[background:transparent]"><table class="dtlx-qldt-table"><thead><tr><th>Giai đoạn</th><th>Yêu cầu</th><th>Kết quả</th><th>Ghi chú</th></tr></thead><tbody>`;
  for (const it of d.items) legal += `<tr><td>${it.group === 'hoc' ? 'Hồ sơ học' : 'Dự sát hạch'}</td><td>${esc(it.label)}</td><td><span class="dtlx-qldt-badge-${badgeOf(it.ok, it.blocking)} [details.dtlx-sec>summary_&]:font-normal [.dtlx-qldt-body_&]:[font-size:var(--fs-small)] inline-block [padding:3px_10px] [border-radius:999px] [font-size:11px] font-bold">${it.ok ? 'Đạt' : it.blocking ? 'Thiếu / chưa đạt' : 'Cần bổ sung'}</span></td><td>${esc(it.note)}</td></tr>`;
  legal += `</tbody></table></div><div class="dtlx-qldt-form-actions dtlx-no-print"><a class="dtlx-qldt-btn inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url('hoc-vien', { action: 'in-don', id, mau: 'x' }))}">In đơn đề nghị học lái xe (Phụ lục X)</a>${d.upgrade ? `<a class="dtlx-qldt-btn inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url('hoc-vien', { action: 'in-don', id, mau: 'xi' }))}">In bản khai thời gian lái xe an toàn (Phụ lục XI)</a>` : ''}</div></div>`;
  h += fold(legal, lacking.length ? chip(`${lacking.length} cần bổ sung`, blocking ? 'red' : 'gray') : chip('Đủ', 'green'));
  if (isOffice(c.me)) { const lt = await officeCard(c, id); if (lt) h += fold(lt, 'Online / trực tiếp'); }
  h += fold(curriculumCard(c, d.curriculum, c.me!.csrf), d.curriculum.lines ? chip(`${(d.curriculum.lines as any[]).length} mục`) : '');
  if (showFees) h += fold(feesCard(c, d.fees), debt > 0 ? chip('Còn ' + numberFormat(debt) + ' đ', overdue > 0 ? 'red' : 'gray') : chip('Đã đóng đủ', 'green'), overdue > 0);
  let hist = `<div class="dtlx-qldt-card"><h2>Lịch sử hồ sơ</h2><div class="dtlx-qldt-table-wrap [background:#fff] [border-radius:10px] overflow-x-auto [box-shadow:0_2px_10px_rgba(13,43,107,.06)] [.dtlx-qldt-body_&]:max-w-[100%] [.dtlx-qldt-body_&]:mb-[20px] max-[768px]:[overflow:visible] max-[768px]:[background:transparent] max-[768px]:[box-shadow:none] max-[768px]:[border-radius:0] [&:has(>_.dtlx-qldt-doc-table)]:[overflow:visible] [&:has(>_.dtlx-qldt-doc-table)]:[border:0] [&:has(>_.dtlx-qldt-doc-table)]:[background:transparent]"><table class="dtlx-qldt-table"><thead><tr><th>Thời điểm</th><th>Người thực hiện</th><th>Thay đổi</th><th>Lý do / ghi chú</th></tr></thead><tbody>
`;
  for (const e of d.events) hist += `<tr><td>${esc(e.at)}</td><td>${esc(e.actor)}</td><td>${esc(e.lines.length ? e.lines.join('; ') : 'Cập nhật thông tin hồ sơ')}</td><td>${esc(e.reason) || '—'}</td></tr>`;
  if (!d.events.length) hist += '<tr><td colspan="4">Chưa có lịch sử theo dõi mới. Các thay đổi từ trước vẫn nằm trong nhật ký hệ thống nếu đã được ghi nhận.</td></tr>';
  hist += '\n</tbody></table></div></div>';
  h += fold(hist, chip(String(d.events.length)));
  return h;
}

/* ---------------- In đơn Phụ lục X / XI ---------------- */
const dots = (value: unknown, width = 30) => (String(value ?? '').trim() !== '' ? `<strong>${esc(String(value).trim())}</strong>` : '.'.repeat(width));
const dateVn = (d: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(d ?? '')) ? dmy(String(d)) : '...../...../.......');

const FORM_CSS = '.dtlx-legal-form{background:#fff;max-width:760px;margin:0 auto;padding:40px 48px;line-height:1.9;color:#111;font-family:"Times New Roman",serif;font-size:16px}.dtlx-legal-form h3{text-align:center;margin:18px 0 4px;font-size:18px}.dtlx-legal-form .nation{text-align:center;font-weight:700;margin:0}.dtlx-legal-form .motto{text-align:center;margin:0 0 6px;text-decoration:underline}.dtlx-legal-form .photo{float:left;width:3cm;height:4cm;border:1px solid #333;display:flex;align-items:center;justify-content:center;text-align:center;font-size:12px;margin:0 16px 8px 0}.dtlx-legal-form .sign{text-align:right;margin-top:24px}.dtlx-legal-form .sign p{margin:0;text-align:center;display:inline-block}.dtlx-legal-form .ref{font-size:12px;font-style:italic;text-align:center;margin:0}.dtlx-legal-form,.dtlx-legal-form *{font-family:"Times New Roman",Times,serif!important}@media print{.dtlx-legal-form{padding:0;max-width:none}[sbz-plugin-type=chatbox]{display:none!important}}';

export async function printForm(c: Ctx, id: number, mau: string): Promise<string | null> {
  const r = await api<{ name: string; meta: Record<string, string> }>(c, `/students/${id}/print`);
  if (r.status !== 200) return null;
  const { name, meta: m } = r.data;
  const center = c.siteName;
  const foreign = m.quoc_tich === 'Nước ngoài';
  const idLine = foreign
    ? `Hộ chiếu số: ${dots(m.ho_chieu_so, 20)} · Giấy tờ cư trú: ${dots(`${m.cu_tru_loai ?? ''} ${m.cu_tru_so ?? ''}`.trim(), 20)}`
    : `Số căn cước công dân hoặc Căn cước: ${dots(m.cccd, 15)} ngày cấp ${dateVn(m.cccd_ngay_cap)} nơi cấp: ${dots(m.cccd_noi_cap, 20)}`;
  const licenseLine = `số: ${dots(m.gplx_cu_so, 20)} hạng ${dots(m.gplx_cu_hang, 6)}<br>do: ${dots(m.gplx_cu_noi_cap, 40)} cấp ngày: ${dateVn(m.gplx_cu_ngay_cap)}`;
  let h = `<style>${FORM_CSS}</style>`;
  h += `<div class="dtlx-no-print max-[640px]:[.dtlx-qldt-body_&]:gap-[10px] max-[640px]:[.dtlx-qldt-body_&_>_span]:[flex:1_1_auto] flex justify-between items-center mb-[18px] gap-[12px] flex-wrap max-[560px]:items-stretch max-[560px]:[&_.dtlx-qldt-btn]:justify-center [.dtlx-qldt-body_&]:justify-end [.dtlx-qldt-body_&]:items-center [.dtlx-qldt-body_&]:gap-[12px] [.dtlx-qldt-body_&_>_span]:[margin-right:auto] [.dtlx-qldt-body_&_>_span]:[font-size:13px] [.dtlx-qldt-body_&_>_span]:[color:#64748b] [&_.dtlx-ss]:inline-block [&_.dtlx-ss]:[width:auto] [&_.dtlx-ss]:min-w-[170px] [&_form]:items-center"><a class="dtlx-qldt-btn inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url('hoc-vien', { action: 'xem', id }))}">← Quay lại hồ sơ</a><button type="button" class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" onclick="window.print()">In / Lưu PDF</button></div>`;
  h += '<div class="dtlx-legal-form"><p class="nation">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</p><p class="motto">Độc lập - Tự do - Hạnh phúc</p>';
  let signDate = '', who = '';
  if (mau === 'xi') {
    h += '<p class="ref">Mẫu Phụ lục XI ban hành kèm theo Thông tư số 14/2025/TT-BXD</p><h3>BẢN KHAI<br>THỜI GIAN LÁI XE AN TOÀN</h3>';
    h += `<p>Kính gửi: <strong>${esc(center)}</strong></p>`;
    h += `<p>Tôi là: ${dots(name, 40)}<br>Ngày, tháng, năm sinh: ${dateVn(m.ngay_sinh)}<br>${idLine}`;
    h += `<br>Hiện tại tôi có giấy phép lái xe ${licenseLine}`;
    h += `<br>Từ ngày được cấp giấy phép lái xe đến nay, tôi đã có ${dots(m.nam_lai_xe_an_toan, 6)} năm lái xe an toàn.`;
    h += `<br>Đề nghị <strong>${esc(center)}</strong> cho tôi được học nâng hạng giấy phép lái xe hạng ${dots(m.hang_dang_ky, 6)}.</p>`;
    h += '<p>Tôi xin chịu trách nhiệm trước pháp luật về nội dung khai trên.</p>';
    signDate = m.ban_khai_ngay ?? ''; who = 'NGƯỜI KHAI';
  } else {
    h += '<p class="ref">Mẫu Phụ lục X ban hành kèm theo Thông tư số 14/2025/TT-BXD</p><div class="photo">Ảnh màu<br>3 cm x 4 cm<br>chụp không<br>quá 06 tháng</div><h3>ĐƠN ĐỀ NGHỊ HỌC LÁI XE</h3><div class="![clear:both]"></div>';
    h += `<p>Kính gửi: <strong>${esc(center)}</strong></p>`;
    h += `<p>Tôi là: ${dots(name, 40)}<br>Ngày, tháng, năm sinh: ${dateVn(m.ngay_sinh)}<br>${idLine}`;
    h += `<br>Đã có giấy phép lái xe ${licenseLine}`;
    h += `<br>Đề nghị cho tôi được học lái xe hạng: ${dots(m.hang_dang_ky, 6)}`;
    const tuoc = m.tuoc_gplx ?? '';
    h += `<br>Vi phạm hành chính trong lĩnh vực giao thông đường bộ với hình thức tước quyền sử dụng giấy phép lái xe: có ${tuoc === 'co' ? '☒' : '☐'} &nbsp; không ${tuoc === 'khong' ? '☒' : '☐'}</p>`;
    h += '<p>Tôi xin cam đoan những điều ghi trên là đúng sự thật, nếu sai tôi xin hoàn toàn chịu trách nhiệm.</p>';
    signDate = m.don_ngay ?? ''; who = 'NGƯỜI LÀM ĐƠN';
  }
  const ok = /^\d{4}-\d{2}-\d{2}$/.test(signDate);
  h += `<div class="sign"><p>.................., ngày ${ok ? signDate.slice(8, 10) : '.....'} tháng ${ok ? signDate.slice(5, 7) : '.....'} năm ${ok ? signDate.slice(0, 4) : '20.....'}<br><strong>${who}</strong><br><em>(Ký và ghi rõ họ, tên)</em><br><br><br><br>${esc(name)}</p></div></div>`;
  return h;
}

/* ---------------- Học phí và các lần thanh toán (biz_student_fees + extra_fees_summary) ---------------- */
const EXTRA_LABELS = EXTRA_FEE_TYPES;
export function feesCard(c: Ctx, f: any, isStudent = false): string {
  const vnd = (n: number) => numberFormat(n) + ' đ';
  const overdue = (f.schedule as any[]).reduce((a, r) => a + (r.overdue ? r.remaining : 0), 0);
  let h = `<div class="dtlx-qldt-card"><h2>Học phí và các lần thanh toán</h2><p>Tổng học phí: <strong>${vnd(f.total)}</strong> · Đã đóng ròng: <strong>${vnd(f.paid)}</strong> · Còn phải đóng: <strong>${vnd(Math.max(0, f.total - f.paid))}</strong></p>`;
  if (overdue > 0) h += `<div class="[padding:14px_18px] [margin:16px_0] [border:1px_solid_#fecaca] rounded-[10px] bg-[#fff1f2] text-[#991b1b]" role="alert">Học phí đã quá hạn: <strong>${vnd(overdue)}</strong>. Vui lòng thanh toán hoặc liên hệ trung tâm để đối soát.</div>`;
  if ((f.schedule as any[]).length) h += '<h3>Lịch đóng học phí</h3>' + bizTable(['Đợt', 'Hạn đóng', 'Phải đóng', 'Đã phân bổ', 'Còn lại', 'Trạng thái'], (f.schedule as any[]).map((r, i) => ['Đợt ' + (i + 1), r.date || 'Chưa định ngày', vnd(r.amount), vnd(r.paid), vnd(r.remaining), r.overdue ? 'Quá hạn' : r.remaining > 0 ? (r.date ? 'Chưa đến hạn' : 'Chưa định ngày') : 'Đã đóng đủ']));
  else h += '<p>Chưa thiết lập các đợt đóng học phí.</p>';
  const ex = f.extra as any[];
  if (ex.length) {
    const total = ex.reduce((a, r) => a + r.amount, 0), paid = ex.reduce((a, r) => a + r.settled, 0);
    if (isStudent) h += '<p>Để thanh toán khoản phí khác, vui lòng liên hệ trung tâm đối soát riêng.</p>';
    h += `<h3>Khoản phí khác</h3><p>Tổng: ${vnd(total)} · Đã thu: ${vnd(paid)} · Còn phải thu: ${vnd(total - paid)}</p>` + bizTable(['Khoản phí', 'Hạn đóng', 'Số tiền', 'Đã thu', 'Còn lại', 'Trạng thái', 'Ghi chú'], ex.map((r) => [EXTRA_LABELS[r.type] ?? 'Khoản khác', r.due, vnd(r.amount), vnd(r.settled), vnd(r.remaining), r.status, r.note]));
    if (!isStudent && !isHiddenPage('tai-san-cong-no') && coQuyenModule(c.me, 'tai-san-cong-no')) h += `<p><a href="${esc(url('tai-san-cong-no'))}">Thu khoản phí tại Tài sản / công nợ</a></p>`;
  }
  h += '<h3>Lịch sử phiếu thu</h3>' + bizTable(['Phiếu thu', 'Ngày thu', 'Số tiền', 'Phương thức', 'Ghi chú', 'Phân bổ khi thu'], (f.receipts as any[]).map((r) => [r.code, r.date, vnd(r.amount), r.method, r.note, r.allocation]));
  return h + '</div>';
}

/* ---------------- Nội dung học (curriculum_render_student) ---------------- */
export function curriculumCard(c: Ctx, cu: any, csrf: string): string {
  let h = '<div class="dtlx-qldt-card" id="noi-dung-hoc"><h2>Nội dung học</h2>';
  if (!cu.course) return h + '<p>Chưa xác định được khóa học của học viên (chọn hạng/lớp có liên kết khóa học).</p></div>\n';
  if (!cu.hasRows) return h + `<p>Khóa <strong>${esc(cu.course.title)}</strong> chưa cấu hình nội dung học.${coQuyenModule(c.me, 'noi-dung-website') ? ` <a href="${esc(url('noi-dung-website', { action: 'course-edit', id: cu.course.id, tab: 'noi-dung' }))}">Cấu hình ngay</a>.` : ''}</p></div>\n`;
  h += `<p>Theo khóa <strong>${esc(cu.course.title)}</strong>${cu.upgradeFrom ? ' · nâng từ hạng ' + esc(cu.upgradeFrom) : ''}. Danh sách được chốt khi đăng ký. Số đã học chỉ tính các buổi giáo viên đã điểm danh “Có mặt”; mỗi buổi chỉ thuộc một hạng mục nên không bị cộng trùng. Giờ ban đêm là phần thời gian trong khung 18:00–05:00 của buổi đường trường.</p>`;
  h += '<div class="dtlx-qldt-table-wrap [background:#fff] [border-radius:10px] overflow-x-auto [box-shadow:0_2px_10px_rgba(13,43,107,.06)] [.dtlx-qldt-body_&]:max-w-[100%] [.dtlx-qldt-body_&]:mb-[20px] max-[768px]:[overflow:visible] max-[768px]:[background:transparent] max-[768px]:[box-shadow:none] max-[768px]:[border-radius:0] [&:has(>_.dtlx-qldt-doc-table)]:[overflow:visible] [&:has(>_.dtlx-qldt-doc-table)]:[border:0] [&:has(>_.dtlx-qldt-doc-table)]:[background:transparent]"><table class="dtlx-qldt-table"><thead><tr><th>Nội dung</th><th>Yêu cầu</th><th>Đã học</th><th>Tình trạng</th></tr></thead><tbody>';
  for (const l of cu.lines as any[]) h += `<tr><td><strong>${esc(l.name)}</strong>${l.required ? ' <span class="dtlx-qldt-badge-gray [details.dtlx-sec>summary_&]:font-normal [.dtlx-qldt-body_&]:[font-size:var(--fs-small)] inline-block [padding:3px_10px] [border-radius:999px] [font-size:11px] font-bold">Bắt buộc</span>' : ''}${l.note ? `<br><small>${esc(l.note)}</small>` : ''}</td><td>${esc(l.amount)}</td><td>${esc(l.learned)}</td><td><span class="dtlx-qldt-badge-${l.badge[0]} [details.dtlx-sec>summary_&]:font-normal [.dtlx-qldt-body_&]:[font-size:var(--fs-small)] inline-block [padding:3px_10px] [border-radius:999px] [font-size:11px] font-bold">${esc(l.badge[1])}</span></td></tr>`;
  h += '</tbody></table></div>';
  if (cu.canEditOnline) h += `<form method="post" class="dtlx-qldt-form"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(csrf)}"><input type="hidden" name="operation_token" value="${esc(cu.token)}"><input type="hidden" name="business_action" value="online_hours"><div class="dtlx-qldt-field"><label>Giờ học lý thuyết online đã hoàn thành</label><input name="online_hours" inputmode="decimal" value="${esc(String(Number(cu.onlineHours) || 0))}"></div><button class="dtlx-qldt-btn inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Lưu giờ online</button></form>`;
  return h + '</div>\n';
}
