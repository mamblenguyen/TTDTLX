'use client';

import { useEffect, useRef, useState } from 'react';

interface Fields { so?: string; ho_ten?: string; ngay_sinh?: string; gioi_tinh?: string; dia_chi?: string; que_quan?: string; ngay_cap?: string; noi_cap?: string; het_han?: string; hang?: string }
interface Slot { key: 'cccd_front' | 'cccd_back' | 'gplx'; label: string; hint: string }
const SLOTS: Slot[] = [
  { key: 'cccd_front', label: 'CCCD mặt trước', hint: 'Họ tên, số, ngày sinh, địa chỉ' },
  { key: 'cccd_back', label: 'CCCD mặt sau', hint: 'Ngày cấp, nơi cấp' },
  { key: 'gplx', label: 'GPLX (nếu có)', hint: 'Số, hạng, ngày cấp, nơi cấp' },
];

/** Thu nhỏ ảnh chụp (tối đa 1800px, JPEG) cho nhẹ khi quét và lưu; lỗi thì dùng ảnh gốc. */
async function shrink(file: File): Promise<File> {
  try {
    const bmp = await createImageBitmap(file), k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.9));
    return blob ? new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
  } catch { return file; }
}
/** Đặt giá trị cho ô của form (kể cả ô do React quản lý) và đánh dấu ô vừa tự điền. */
function setField(form: HTMLFormElement, name: string, v: string): boolean {
  const el = form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | null;
  if (!el || !('value' in el) || !v) return false;
  if (el instanceof HTMLSelectElement && ![...el.options].some((o) => o.value === v)) return false;
  Object.getOwnPropertyDescriptor(el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype, 'value')!.set!.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
  el.classList.add('ring-2', 'ring-amber-400');
  return true;
}
/** Số thứ tự dòng giấy tờ (docs[i]) theo loại, để điền vào đúng bảng giấy tờ. */
function docIndex(form: HTMLFormElement, type: string): number {
  for (const el of Array.from(form.querySelectorAll<HTMLInputElement>('input[type=hidden][name^="docs["][name$="][type]"]'))) if (el.value === type) return Number(/docs\[(\d+)\]/.exec(el.name)![1]);
  return -1;
}
function attach(form: HTMLFormElement, name: string, file: File): boolean {
  const el = form.elements.namedItem(name) as HTMLInputElement | null;
  if (!el || el.type !== 'file') return false;
  const dt = new DataTransfer(); dt.items.add(file); el.files = dt.files; el.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}

/**
 * Quét CCCD / GPLX: chụp hoặc chọn ảnh → máy chủ đọc chữ (không gửi ra ngoài) → tự điền các ô liên quan và gắn ảnh vào bảng giấy tờ để lưu cùng hồ sơ.
 * `required` = CCCD bắt buộc (thêm mới học viên trong nước): thiếu số CCCD hoặc ảnh hai mặt thì không gửi được biểu mẫu.
 */
export function DocScanner({ getForm, required }: { getForm: () => HTMLFormElement | null; required: boolean }) {
  const [files, setFiles] = useState<Partial<Record<Slot['key'], File>>>({}), [busy, setBusy] = useState<string>(''), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null), [filled, setFilled] = useState<string[]>([]);
  const filesRef = useRef(files); filesRef.current = files;
  // CCCD bắt buộc: hai ô tải ảnh CCCD trong bảng giấy tờ phải có ảnh (ảnh quét ở trên được gắn vào đó)
  useEffect(() => {
    const form = getForm(), i = form ? docIndex(form, 'CCCD') : -1;
    if (!form || i < 0) return;
    const els = [`doc_file_${i}`, `doc_file_${i}_b`].map((n) => form.elements.namedItem(n) as HTMLInputElement | null).filter(Boolean) as HTMLInputElement[];
    for (const el of els) el.required = required;
    return () => { for (const el of els) el.required = false; };
  }, [required, getForm]);

  async function pick(slot: Slot['key'], raw: File | undefined) {
    if (!raw) return;
    const form = getForm(); if (!form) return;
    setBusy(slot); setMsg(null);
    const f = await shrink(raw), next = { ...filesRef.current, [slot]: f }; setFiles(next);
    try {
      const kind = slot === 'gplx' ? 'gplx' : 'cccd', fd = new FormData(); fd.set('kind', kind);
      for (const x of kind === 'gplx' ? [next.gplx] : [next.cccd_front, next.cccd_back]) if (x) fd.append('files', x);
      const res = await fetch('/api/doc-scan', { method: 'POST', body: fd, credentials: 'same-origin' }), data = await res.json().catch(() => ({}));
      if (!res.ok) { setMsg({ ok: false, text: data?.message || 'Không quét được ảnh này.' }); return; }
      const fl: Fields = data.fields ?? {}, done: string[] = [], put = (n: string, v: string | undefined, label: string) => { if (v && setField(form, n, v) && label) done.push(label); };
      if (kind === 'cccd') {
        put('ho_ten', fl.ho_ten, 'Họ tên'); put('ngay_sinh', fl.ngay_sinh, 'Ngày sinh'); put('cccd', fl.so, 'Số CCCD'); put('dia_chi', fl.dia_chi, 'Địa chỉ');
        put('gioi_tinh', fl.gioi_tinh, 'Giới tính'); put('cccd_ngay_cap', fl.ngay_cap, 'Ngày cấp CCCD'); put('cccd_noi_cap', fl.noi_cap, 'Nơi cấp CCCD');
        const i = docIndex(form, 'CCCD');
        if (i >= 0) {
          put(`docs[${i}][document_no]`, fl.so, ''); put(`docs[${i}][issue_date]`, fl.ngay_cap, ''); put(`docs[${i}][issuer]`, fl.noi_cap, '');
          if (next.cccd_front) attach(form, `doc_file_${i}`, next.cccd_front); if (next.cccd_back) attach(form, `doc_file_${i}_b`, next.cccd_back);
        }
      } else {
        put('gplx_cu_hang', fl.hang, 'Hạng GPLX'); put('gplx_cu_so', fl.so, 'Số GPLX'); put('gplx_cu_ngay_cap', fl.ngay_cap, 'Ngày cấp GPLX'); put('gplx_cu_noi_cap', fl.noi_cap, 'Nơi cấp GPLX');
        const i = docIndex(form, 'GPLX');
        if (i >= 0) { put(`docs[${i}][document_no]`, fl.so, ''); put(`docs[${i}][issue_date]`, fl.ngay_cap, ''); put(`docs[${i}][expiry_date]`, fl.het_han, ''); put(`docs[${i}][issuer]`, fl.noi_cap, ''); if (next.gplx) attach(form, `doc_file_${i}`, next.gplx); }
        else if (data.found) done.push('(hạng đăng ký này không có mục GPLX đang có nên chưa lưu thông tin GPLX)');
      }
      setFilled(done);
      setMsg({ ok: !!data.found, text: data.message });
    } catch { setMsg({ ok: false, text: 'Không kết nối được máy chủ để quét. Thử lại hoặc nhập tay.' }); }
    finally { setBusy(''); }
  }

  return (
    <section aria-label="Quét giấy tờ" className="mb-5 rounded-xl border border-brand/30 bg-brand/5 p-4" data-doc-scan>
      <h3 className="mb-1 mt-0 text-[15px] font-bold text-slate-800">Quét giấy tờ để tự điền{required ? ' (CCCD bắt buộc)' : ''}</h3>
      <p className="mb-3 mt-0 text-[13px] text-slate-600">Chụp hoặc chọn ảnh giấy tờ: hệ thống đọc chữ ngay trên máy chủ (ảnh không gửi ra ngoài), tự điền các ô bên dưới và lưu ảnh vào hồ sơ giấy tờ của học viên. Đặt giấy tờ phẳng, đủ sáng, thấy đủ 4 góc. <strong>Luôn kiểm tra lại các ô vừa điền</strong> (viền vàng) trước khi lưu.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        {SLOTS.map((s) => (
          <label key={s.key} className="block rounded-lg border border-dashed border-slate-300 bg-white p-3 text-sm">
            <span className="font-semibold text-slate-800">{s.label}{required && s.key !== 'gplx' ? <span className="text-red-600"> *</span> : null}</span>
            <small className="block text-xs text-slate-500">{s.hint}</small>
            <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" data-scan-slot={s.key} onChange={(e) => { void pick(s.key, e.target.files?.[0]); e.target.value = ''; }} className="mt-2 block w-full text-[13px]" />
            {busy === s.key ? <small className="mt-1 block font-semibold text-brand">Đang đọc ảnh…</small> : files[s.key] ? <small className="mt-1 block font-semibold text-emerald-700">✓ Đã nhận ảnh</small> : null}
          </label>
        ))}
      </div>
      {msg ? <p role="status" className={`mb-0 mt-3 rounded-lg px-3 py-2 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900'}`}>{msg.text}{filled.length ? ` Đã điền: ${filled.join(', ')}.` : ''}</p> : null}
    </section>
  );
}
