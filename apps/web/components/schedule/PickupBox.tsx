import { dmy } from '@/lib/format';
import type { DatRideItem } from '@/lib/calendar';

export interface PickupItem {
  arriveAt?: string; pickupAt?: string; learnAt?: string;   // giờ về tới trung tâm, giờ đón tại nhà (ước lượng), giờ học của học viên
  /** di = rước đi; ve = chở về sau buổi học (pickupAt = giờ xuất phát ở trung tâm, dropAt = giờ tới điểm trả) */ chieu?: 'di' | 've'; dropAt?: string; tuLo?: boolean;
  id: number; studentId: number; name: string; phone: string; address: string; kind: string; kindLabel: string; extra: number; date: string; planned: boolean;
  dat: { sessionId: number; date: string; start: string; end: string; teacherName: string; plate: string } | null;
}

const digits = (p: string) => p.replace(/[^0-9+]/g, '');
const zalo = (p: string) => `https://zalo.me/${digits(p).replace(/^\+?84/, '0')}`;
const maps = (a: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(a)}`;
const link = 'font-semibold text-brand hover:underline';

/** Liên hệ nhanh học viên: gọi, nhắn Zalo, xem đường đi tới điểm đón. */
function Contact({ p }: { p: PickupItem }) {
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
      {p.phone ? <a className={link} href={`tel:${digits(p.phone)}`}>📞 {p.phone}</a> : <span className="text-slate-500">Chưa có số điện thoại</span>}
      {p.phone ? <a className={link} target="_blank" rel="noopener noreferrer" href={zalo(p.phone)}>💬 Zalo</a> : null}
      {p.address ? <a className={link} target="_blank" rel="noopener noreferrer" href={maps(p.address)}>📍 Xem đường đi</a> : null}
    </span>
  );
}

/**
 * Thông tin rước hiện thẳng trên lịch để thầy và học viên không cần mở thông báo.
 * - `pickups` (buổi DAT): học viên thầy phải đi rước, kèm điểm đón và cách liên hệ.
 * - `source` (buổi sân thô / cảm ứng): học viên ở tỉnh cần rước và đã ghép vào buổi DAT nào.
 * `student`: học viên xem thông tin của chính mình (câu chữ xưng "bạn").
 */
export function PickupBox({ pickups, source, student = false }: { pickups?: PickupItem[]; source?: PickupItem[]; student?: boolean }) {
  if (!pickups?.length && !source?.length) return null;
  const extra = (pickups ?? []).reduce((n, p) => n + (p.extra || 0), 0);
  return (
    <div className="mt-3 rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-950">
      {pickups?.length ? (
        <>
          <h3 className="mb-1 mt-0 text-[14px] font-bold">🚗 Buổi này có đi rước {pickups.length} học viên{extra ? ` (đã cộng ${extra} phút đi rước vào buổi)` : ''}</h3>
          <p className="mb-2 mt-0 text-xs text-sky-800">Thầy tự sắp tuyến cho hợp lý. Liên hệ học viên trước khi đến đón.</p>
          <ul className="m-0 list-none p-0">
            {pickups.map((p) => (
              <li key={p.id} className="mb-2 border-t border-sky-200 pt-2 first:border-t-0 first:pt-0">
                <strong>{p.name}</strong> <span className="text-sky-800">({p.chieu === 've' ? 'chở về sau ' + p.kindLabel.toLowerCase() : p.kindLabel} ngày {dmy(p.date)}{p.extra ? ` · +${p.extra} phút` : ''})</span>
                <span className="block">Điểm đón: {p.address || <em>chưa có địa chỉ</em>}</span>
                {p.pickupAt ? (p.chieu === 've' ? <span className="block">Xuất phát ở trung tâm khoảng <strong>{p.pickupAt}</strong>, tới nơi khoảng {p.dropAt || '—'}</span> : <span className="block">Đón khoảng <strong>{p.pickupAt}</strong>, về trung tâm {p.arriveAt}{p.learnAt ? <>, học viên vào học lúc <strong>{p.learnAt}</strong></> : null}</span>) : null}
                <Contact p={p} />
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {source?.length ? (
        <>
          <h3 className="mb-1 mt-0 text-[14px] font-bold">{student ? '🚗 Trung tâm rước bạn đi học' : '🚗 Học viên ở tỉnh cần rước cho buổi này'}</h3>
          <ul className="m-0 list-none p-0">
            {source.map((p) => (
              <li key={p.id || `${p.studentId}`} className="mb-2 border-t border-sky-200 pt-2 first:border-t-0 first:pt-0">
                {student ? null : <><strong>{p.name}</strong>{' '}</>}
                {p.planned && p.dat
                  ? <span>{p.chieu === 've' ? (student ? 'Sau buổi học, thầy ' : 'Chở về: buổi DAT ') : student ? 'Thầy ' : 'Đã ghép buổi DAT '}{student ? p.dat.teacherName.replace(/^(Thầy|Cô)\s+/i, '') + (p.chieu === 've' ? ` chở bạn về (xuất phát khoảng ${p.pickupAt || '—'})` : ' sẽ đón bạn') : `${dmy(p.dat.date)} ${p.dat.start}–${p.dat.end} (${p.dat.teacherName}${p.dat.plate ? ' · xe ' + p.dat.plate : ''})`} tại: <strong>{p.address || 'chưa có địa chỉ'}</strong>{student ? `${p.pickupAt ? `, dự kiến khoảng ${p.pickupAt}${p.learnAt ? ` (kịp về trước giờ học ${p.learnAt})` : ''}` : ''}. Giữ điện thoại, thầy sẽ liên hệ khi đến.` : ''}{!student && p.pickupAt ? <span className="block">Đón khoảng <strong>{p.pickupAt}</strong>, về trung tâm {p.arriveAt}{p.learnAt ? `, học ${p.learnAt}` : ''}</span> : null}</span>
                  : p.tuLo ? <span className="text-slate-600">{p.chieu === 've' ? 'Học viên tự về.' : 'Học viên tự đi, không cần rước.'}</span>
                  : <span className="text-amber-800">{student ? 'Bạn ở xa nên được rước: trung tâm đang sắp xếp thầy đón, sẽ báo bạn sớm.' : 'Chưa ghép vào buổi DAT nào (chờ người sắp lịch xếp rước).'}</span>}
                {student ? null : <span className="block"><Contact p={p} /></span>}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

/** Dấu hiệu nhỏ trên ô lịch / danh sách: buổi này có rước. */
export const hasPickup = (e: { pickups?: unknown[]; pickup_source?: unknown[]; pickupSource?: unknown[]; pickup?: unknown; dat_rides?: unknown[] }): boolean => !!(e.pickups?.length || e.pickup_source?.length || e.pickupSource?.length || e.pickup || e.dat_rides?.length);

/** Dòng ngắn trên ô buổi DAT: giờ đón, điểm đón (ghép rước DAT đã xếp). */
export const datRideLine = (e: { dat_rides?: DatRideItem[] }): string => (e.dat_rides ?? []).filter((r) => r.trang_thai === 'da_xep' && r.gio_don).map((r) => `Đón ${r.gio_don}${r.diem_don ? ` tại ${r.diem_don.ten}` : ''}${r.hoc_vien ? ` (${r.hoc_vien})` : ''}`).join(' · ');

const TRA_LOI: Record<string, string> = { dong_y: 'đã đồng ý', doi_diem_don: 'xin đổi điểm đón', khong_di: 'không đi' };
/** Hộp "Ghép rước DAT" trong chi tiết buổi DAT (học viên Cần Thơ được đón tại điểm đón chung, học ghép với học viên đang lái). */
export function DatRideBox({ rides, student = false }: { rides?: DatRideItem[]; student?: boolean }) {
  if (!rides?.length) return null;
  return (
    <div className="mb-3 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2.5 text-[13px] text-sky-950">
      <h3 className="mb-1 mt-0 text-[14px] font-bold">🚗 {student ? 'Trung tâm đón bạn' : 'Ghép rước DAT: đón học viên'}</h3>
      <ul className="m-0 list-none space-y-1 p-0">{rides.map((r) => (
        <li key={r.ma_ghep}>
          {r.hoc_vien ? <><b>{r.hoc_vien}</b>{r.sdt ? <> · <a className="text-brand hover:underline" href={`tel:${r.sdt}`}>{r.sdt}</a></> : null} · </> : null}
          {r.trang_thai === 'da_xep' && r.gio_don ? <>Đón lúc <b>{r.gio_don}</b>{r.diem_don ? <> tại <b>{r.diem_don.ten}</b>{r.diem_don.dia_chi ? ` (${r.diem_don.dia_chi})` : ''}{r.diem_don.ghi_chu ? ` · ${r.diem_don.ghi_chu}` : ''} · <a className="text-brand hover:underline" href={`https://www.google.com/maps?q=${r.diem_don.lat},${r.diem_don.lng}`} target="_blank" rel="noopener noreferrer">bản đồ</a></> : null}</> : <span className="text-amber-800">Đang chờ trung tâm chọn điểm đón</span>}
          {!student && r.tra_loi ? <span className="text-slate-600"> · Học viên {TRA_LOI[r.tra_loi] ?? r.tra_loi}</span> : null}
          {!student ? <span className="text-slate-500"> · {r.ma_ghep}</span> : null}
        </li>
      ))}</ul>
      {!student ? <p className="mb-0 mt-1 text-xs text-slate-600">Km quãng đi đón tính cho học viên đang lái, không tính cho học viên được đón.</p> : null}
    </div>
  );
}
