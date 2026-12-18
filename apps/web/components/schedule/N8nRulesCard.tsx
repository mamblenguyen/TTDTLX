'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';

interface Rules { remindEveryDays: number; sanThoAfterTheoryDays: number; treoGioAfterSanThoDays: number; maxReminders: number; docWarnDays: number; noticeMaxAgeHours: number; nhacLichTruocNgay: number }
type Field = { k: keyof Rules; label: string; hint: string; min: number; max: number };
const GROUPS: { title: string; note: string; fields: Field[] }[] = [
  { title: 'Mời học viên theo tiến độ', note: 'Việc mời lý thuyết, sân thô, treo giờ, DAT.', fields: [
    { k: 'sanThoAfterTheoryDays', label: 'Mở đăng ký và mời sân thô sau buổi lý thuyết đầu (ngày)', hint: 'Một ô duy nhất: cũng là lúc học viên tự đăng ký được sân thô, sa hình bằng link. 7 = từ tuần thứ 2. 0 = chỉ mở sau khi xong lý thuyết.', min: 0, max: 60 },
    { k: 'treoGioAfterSanThoDays', label: 'Hỏi treo giờ sau khi đủ sân thô (ngày)', hint: '', min: 0, max: 120 },
    { k: 'remindEveryDays', label: 'Nhắc lại sau (ngày)', hint: 'Tính từ lần gửi thành công gần nhất.', min: 1, max: 60 },
    { k: 'maxReminders', label: 'Số lần nhắc tối đa mỗi loại tin', hint: 'Đủ số lần thì dừng nhắc loại tin đó cho học viên.', min: 1, max: 20 },
  ] },
  { title: 'Nhắc buổi học', note: 'Việc nhắc trước buổi lý thuyết, sân thô, DAT (n8n tự chọn giờ gửi, ví dụ 19h).', fields: [
    { k: 'nhacLichTruocNgay', label: 'Nhắc trước buổi học (ngày)', hint: '1 = nhắc ngày mai, 0 = nhắc ngay hôm học. Cũng là số ngày báo trước của thông báo trong ứng dụng (Cài đặt → Lịch gửi thông báo).', min: 0, max: 14 },
  ] },
  { title: 'Tin thông báo khác và giấy tờ', note: 'Đổi/hủy lịch, nhắc học phí, nhắc hạn đóng đợt, giấy tờ sắp hết hạn.', fields: [
    { k: 'noticeMaxAgeHours', label: 'Chỉ gửi Zalo tin thông báo trong (giờ) gần nhất', hint: 'Tin cũ hơn thì không đưa cho n8n, nhân viên vẫn báo tay ở hàng đợi "Cần báo Zalo".', min: 1, max: 168 },
    { k: 'docWarnDays', label: 'Báo giấy tờ sắp hết hạn trước (ngày)', hint: 'Báo nhóm quản lý một lần cho mỗi giấy tờ.', min: 1, max: 180 },
  ] },
];
const FIELDS: Field[] = GROUPS.flatMap((g) => g.fields);
const input = 'min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm';

/** Cài đặt → Sân thô: các mốc ngày hệ thống dùng khi tạo danh sách việc nhắn cho n8n (API viec-can-nhan). Chỉ quản trị. */
export function N8nRulesCard() {
  const [v, setV] = useState<Record<string, string> | null>(null), [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  const load = useCallback(async () => { const r = await fetch('/api/n8n-rules', { cache: 'no-store' }); if (!r.ok) return; const j: Rules = await r.json(); setV(Object.fromEntries(FIELDS.map((f) => [f.k, String(j[f.k])]))); }, []);
  useEffect(() => { void load(); }, [load]);
  async function save() {
    setBusy(true); setMsg(null);
    const r = await fetch('/api/n8n-rules', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.fromEntries(FIELDS.map((f) => [f.k, v?.[f.k] ?? '']))) }), j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setMsg({ t: j.message || 'Chưa lưu được.', bad: true }); return; }
    setV(Object.fromEntries(FIELDS.map((f) => [f.k, String(j[f.k])]))); setMsg({ t: 'Đã lưu. Giá trị ngoài khoảng cho phép được đưa về mặc định.' });
  }
  if (!v) return null;
  return (
    <Card className="mt-4">
      <h2 className="mb-1 mt-0 text-[17px] font-bold text-slate-800">Mốc nhắc việc cho n8n</h2>
      <p className="mb-3 mt-0 text-[13px] text-slate-500">Tất cả mốc ngày và giờ của việc nhắn Zalo qua n8n chỉnh ở đây, một nơi duy nhất; lưu xong có hiệu lực ngay ở lần n8n gọi sau. Chỉ quản trị sửa được. Giá trị ngoài khoảng cho phép được đưa về mặc định.</p>
      {GROUPS.map((g) => (
        <fieldset key={g.title} className="mb-4 min-w-0 border-0 p-0">
          <legend className="mb-0.5 p-0 text-[14px] font-bold text-slate-800">{g.title}</legend>
          <p className="mb-2 mt-0 text-xs text-slate-500">{g.note}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {g.fields.map((f) => (
              <label key={f.k} className="block text-[13px] font-bold text-slate-700">{f.label}
                <input type="number" inputMode="numeric" min={f.min} max={f.max} value={v[f.k]} onChange={(e) => setV({ ...v, [f.k]: e.target.value })} className={`${input} mt-1 font-normal`} />
                {f.hint ? <span className="mt-0.5 block text-xs font-normal text-slate-500">{f.hint}</span> : null}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <div className="mt-3"><Button size="sm" onClick={save} disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu'}</Button></div>
      {msg ? <div role="status" className={`mt-3 rounded-lg border p-2.5 text-sm ${msg.bad ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>{msg.t}</div> : null}
    </Card>
  );
}
