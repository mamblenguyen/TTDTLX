import { dmy } from '@/lib/format';

export interface PickupItem {
  arriveAt?: string; pickupAt?: string; learnAt?: string;   // giờ về tới trung tâm, giờ đón tại nhà (ước lượng), giờ học của học viên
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
                <strong>{p.name}</strong> <span className="text-sky-800">({p.kindLabel} ngày {dmy(p.date)}{p.extra ? ` · +${p.extra} phút` : ''})</span>
                <span className="block">Điểm đón: {p.address || <em>chưa có địa chỉ</em>}</span>
                {p.pickupAt ? <span className="block">Đón khoảng <strong>{p.pickupAt}</strong>, về trung tâm {p.arriveAt}{p.learnAt ? <>, học viên vào học lúc <strong>{p.learnAt}</strong></> : null}</span> : null}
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
                  ? <span>{student ? 'Thầy ' : 'Đã ghép buổi DAT '}{student ? p.dat.teacherName.replace(/^(Thầy|Cô)\s+/i, '') + ' sẽ đón bạn' : `${dmy(p.dat.date)} ${p.dat.start}–${p.dat.end} (${p.dat.teacherName}${p.dat.plate ? ' · xe ' + p.dat.plate : ''})`} tại: <strong>{p.address || 'chưa có địa chỉ'}</strong>{student ? `${p.pickupAt ? `, dự kiến khoảng ${p.pickupAt}${p.learnAt ? ` (kịp về trước giờ học ${p.learnAt})` : ''}` : ''}. Giữ điện thoại, thầy sẽ liên hệ khi đến.` : ''}{!student && p.pickupAt ? <span className="block">Đón khoảng <strong>{p.pickupAt}</strong>, về trung tâm {p.arriveAt}{p.learnAt ? `, học ${p.learnAt}` : ''}</span> : null}</span>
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
export const hasPickup = (e: { pickups?: unknown[]; pickup_source?: unknown[]; pickupSource?: unknown[]; pickup?: unknown }): boolean => !!(e.pickups?.length || e.pickup_source?.length || e.pickupSource?.length || e.pickup);
