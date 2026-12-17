'use client';
import { useState } from 'react';
import { LICENSES } from '@/lib/constants';
import { freeHangText } from '@/lib/hang-text';

const ALL = 'Tất cả hạng';
/** Chọn các hạng giáo viên được dạy: tick từng hạng hoặc “Tất cả hạng”. Lưu vào trường chuyên môn. Chữ tự do có sẵn được giữ nguyên. */
export function HangPicker({ name, value }: { name: string; value?: string }) {
  const init = String(value ?? '').trim();
  const [kept] = useState(() => freeHangText(init, LICENSES));
  const [text, setText] = useState(kept);
  const [all, setAll] = useState(!kept && /^(tất|toàn|all)/i.test(init));
  const [sel, setSel] = useState<string[]>(() => (kept ? [] : init.toUpperCase().split(/[,;\s]+/).filter((c) => LICENSES.includes(c))));
  const toggle = (h: string) => setSel((s) => (s.includes(h) ? s.filter((x) => x !== h) : [...s, h]));
  const locked = !!text.trim();
  const out = locked ? text.trim() : all ? ALL : LICENSES.filter((h) => sel.includes(h)).join(', ');
  return (
    <fieldset className="mb-4">
      <legend className="mb-1.5 block text-sm font-semibold">Hạng được dạy (nếu là Giáo viên)</legend>
      <input type="hidden" name={name} value={out} />
      {kept ? (
        <div className="mb-2">
          <input type="text" aria-label="Nội dung chuyên môn đã nhập" value={text} onChange={(e) => setText(e.target.value)} className="block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm" />
          <p className="mt-1 text-xs text-slate-500">Hồ sơ này đang ghi chuyên môn bằng chữ; nội dung được giữ nguyên khi lưu. Muốn chọn theo hạng thì xoá trống ô trên rồi tick.</p>
        </div>
      ) : null}
      <label className={`mb-2 flex w-fit cursor-pointer items-center gap-2 rounded-lg border border-brand/40 bg-brand/5 px-3 py-1.5 text-sm font-semibold text-brand ${locked ? 'opacity-40' : ''}`}>
        <input type="checkbox" checked={all} disabled={locked} onChange={(e) => setAll(e.target.checked)} /> {ALL}
      </label>
      <div className={`flex flex-wrap gap-2 ${all || locked ? 'pointer-events-none opacity-40' : ''}`}>
        {LICENSES.map((h) => (
          <label key={h} className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm">
            <input type="checkbox" checked={all || sel.includes(h)} disabled={locked} onChange={() => toggle(h)} /> {h}
          </label>
        ))}
      </div>
      <p className="mt-1 text-xs text-slate-500">Không tick hạng nào = không giới hạn hạng.</p>
    </fieldset>
  );
}
