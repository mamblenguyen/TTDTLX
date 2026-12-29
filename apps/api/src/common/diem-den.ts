import { dateToDb, dbToDate, nowVN } from './time';
import { GHEP_RUOC_KEY, GhepRuocCfg, normalizeGhepRuoc, tinhOf } from './ghep-ruoc';
import { needsPickup, noPickup } from './pickup';
import { HEN_CHO_DON, HocVienNoiO, TINH_KHAC, diemDenCua, noiOCua, viTriDonText } from './noi-o';

/** Tự gán điểm đến buổi DAT theo học viên (chạy được trong giao dịch). Nhân viên đã chọn tay (destinationSrc = 'tay') thì không đụng. */
type Db = any;
export const DAT_CAT = 'duong_truong';
export const SRC_TAY = 'tay';
export const srcAuto = (studentId: number): string => `auto:${studentId}`;
export const ownerOfSrc = (src: string | null | undefined): number => Number(/^auto:(\d+)$/.exec(String(src ?? ''))?.[1] ?? 0);
export const NOI_O_SELECT = { id: true, homeProvince: true, address: true, province: true, data: true } as const;

export async function ruocCfg(db: Db): Promise<GhepRuocCfg> { return normalizeGhepRuoc((await db.dataVersion.findFirst({ where: { moduleName: 'option:' + GHEP_RUOC_KEY }, orderBy: { id: 'desc' } }))?.snapshot ?? null); }
export const nguoiHoc = (s: { studentId: number | null; participants?: { studentId: number; kind: string }[] }): number[] => [...new Set([...(s.studentId ? [s.studentId] : []), ...(s.participants ?? []).filter((p) => p.kind === 'participant').map((p) => p.studentId).sort((a, b) => a - b)])];

export interface DoiDiemDen { id: number; ngay: string; bat_dau: string; ket_thuc: string; hoc_vien: string; giao_vien: string; tu: string; den: string; can_chon: boolean }
export interface GanKetQua { doi: DoiDiemDen[]; /** Buổi giữ nguyên vì đã ghép rước. */ daGhepRuoc: number }
/**
 * Gán (lại) điểm đến cho các buổi DAT chưa diễn ra, chưa sửa tay. Điểm đến theo người thứ nhất của buổi; người đó đã rời buổi thì theo người còn lại.
 * Buổi đã ghép rước (điểm đón DAT hoặc rước học viên văn phòng tỉnh) giữ nguyên tuyến.
 */
export async function ganDiemDen(db: Db, where: { ids?: number[]; studentIds?: number[]; tatCa?: boolean; chuaGan?: boolean }, o: { dryRun?: boolean; cfg?: GhepRuocCfg } = {}): Promise<GanKetQua> {
  const out: GanKetQua = { doi: [], daGhepRuoc: 0 };
  const w: any = { type: 'Thực hành', category: DAT_CAT, date: { gte: dateToDb(nowVN().date) } };
  if (where.ids) w.id = { in: where.ids };
  if (where.studentIds) w.destinationSrc = { in: where.studentIds.map(srcAuto) };
  if (where.tatCa) w.destinationSrc = { startsWith: 'auto:' };
  if (where.chuaGan) { w.destinationSrc = null; w.attendance = { none: {} }; }
  const rows: any[] = await db.session.findMany({ where: w, orderBy: [{ date: 'asc' }, { startTime: 'asc' }], include: { participants: true, teacher: { select: { fullName: true } }, pickups: { select: { id: true } }, datRides: { where: { status: 'da_xep' }, select: { id: true } } } });
  if (!rows.length) return out;
  const cfg = o.cfg ?? (await ruocCfg(db));
  const st = new Map<number, HocVienNoiO & { id: number; fullName: string }>((await db.student.findMany({ where: { id: { in: [...new Set(rows.flatMap(nguoiHoc))] } }, select: { ...NOI_O_SELECT, fullName: true } })).map((x: any) => [x.id, x]));
  for (const s of rows) {
    const cu = String(s.destination ?? '').trim();
    if (s.destinationSrc === SRC_TAY || (cu && !s.destinationSrc)) continue;   // sửa tay, hoặc buổi cũ (trước bản này) đã có người chọn tỉnh
    const mem = nguoiHoc(s), own = ownerOfSrc(s.destinationSrc), ai = st.get(own && mem.includes(own) ? own : mem[0]);
    if (!ai) continue;
    if (s.pickups.length || s.datRides.length) { if (diemDenCua(ai, cfg).den !== (cu || null)) out.daGhepRuoc++; continue; }
    const d = diemDenCua(ai, cfg), src = srcAuto(ai.id), tu = tinhOf(cu, cfg), den = tinhOf(d.den, cfg);
    if (tu !== den) out.doi.push({ id: s.id, ngay: dbToDate(s.date), bat_dau: s.startTime, ket_thuc: s.endTime, hoc_vien: mem.map((i) => st.get(i)?.fullName ?? '').filter(Boolean).join(', '), giao_vien: s.teacher?.fullName ?? '', tu, den, can_chon: d.canChon });
    if (!o.dryRun && (s.destinationSrc !== src || (s.destination ?? null) !== d.den)) await db.session.update({ where: { id: s.id }, data: { destination: d.den, destinationSrc: src } });
  }
  return out;
}

/** Cờ của buổi DAT cho trang Lịch. `lech`: buổi ghép có học viên thuộc tỉnh khác điểm đến của buổi. */
export function coDiemDen(s: { destination?: string | null; destinationSrc?: string | null; studentId: number | null; participants?: any[] }, st: Map<number, HocVienNoiO>, cfg: GhepRuocCfg): { can_chon: boolean; lech: boolean } {
  const mem = nguoiHoc(s), den = tinhOf(s.destination, cfg), own = ownerOfSrc(s.destinationSrc), ai = st.get(own && mem.includes(own) ? own : mem[0]);
  return { can_chon: s.destinationSrc !== SRC_TAY && !String(s.destination ?? '').trim() && !!ai && diemDenCua(ai, cfg).canChon, lech: mem.length > 1 && mem.some((i) => { const x = st.get(i); return !!x && tinhOf(diemDenCua(x, cfg).den, cfg) !== den; }) };
}

/** Dòng cho thầy trong tin buổi DAT: điểm đến, tỉnh nơi ở và chỗ đón của từng học viên. Buổi loại khác: ''. */
export async function datChoThay(db: Db, sessionId: number): Promise<string> {
  const s = await db.session.findUnique({ where: { id: sessionId }, include: { participants: true, datRides: { where: { status: 'da_xep' }, include: { point: true } } } });
  if (!s || s.category !== DAT_CAT) return '';
  const cfg = await ruocCfg(db), ids = nguoiHoc(s);
  const st: any[] = ids.length ? await db.student.findMany({ where: { id: { in: ids } }, select: { ...NOI_O_SELECT, fullName: true, pickupSpot: true, pickupLat: true, pickupLng: true } }) : [];
  const dong = ids.map((i) => st.find((x) => x.id === i)).filter(Boolean).map((x) => {
    const t = noiOCua(x, cfg).tinh, r = s.datRides.find((y: any) => y.studentId === x.id), spot = viTriDonText(x);
    const don = r?.point ? `đón tại ${r.point.name} lúc ${r.gioDon}` : noPickup(x.data) ? 'học viên tự đi' : spot ? `vị trí đón học viên báo: ${spot}` : HEN_CHO_DON;
    return `${x.fullName}: tỉnh nơi ở ${t || 'chưa rõ'}${needsPickup(x.province) ? ` (đăng ký tại văn phòng ${String(x.province).trim()})` : ''}. ${don.charAt(0).toUpperCase()}${don.slice(1)}.`;
  });
  return [`Điểm đến: ${tinhOf(s.destination, cfg)}.`, ...dong].join(' ');
}

/** Các trường tỉnh nơi ở trả cho n8n (tom-tat, API 6, R1, R3). */
export function noiOChoN8n(st: HocVienNoiO, cfg: GhepRuocCfg) { const n = noiOCua(st, cfg); return { tinh_noi_o: n.tinh || null, tinh_noi_o_da_xac_nhan: n.daXacNhan }; }
export { TINH_KHAC };
/** Vị trí đón học viên tự báo, cho n8n và trang hồ sơ (null = chưa báo). */
export const viTriDonOut = (st: { pickupSpot?: string | null; pickupLat?: any; pickupLng?: any; pickupSpotAt?: Date | null }) => (st.pickupSpot || st.pickupLat != null ? { noi_dung: st.pickupSpot ?? '', lat: st.pickupLat != null ? Number(st.pickupLat) : null, lng: st.pickupLng != null ? Number(st.pickupLng) : null, luc: st.pickupSpotAt?.toISOString() ?? null } : null);
