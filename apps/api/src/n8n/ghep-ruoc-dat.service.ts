/**
 * Ghép rước khi học DAT (học viên đăng ký ở Cần Thơ, ô "tỉnh" trên hồ sơ để trống).
 * Một chuyến rước = một buổi DAT ghép 2 người: học viên A đang lái thì xe chạy từ trung tâm tới điểm đón chung để đón học viên B, rồi hai người học chung.
 * Km quãng đi đón do thầy báo cáo như km DAT bình thường và tính cho người đang lái (A).
 * Học viên ở văn phòng tỉnh (ô "tỉnh" có giá trị) học DAT tại nơi đăng ký và dùng luồng rước sân thô / cảm ứng / thi đã có (PickupService), không dùng luồng này.
 */
import { noiOChoN8n, viTriDonOut } from '../common/diem-den';
import { capNhatDiemDen } from '../sessions/diem-den.service';
import { BadRequestException, Body, Controller, Get, HttpException, Injectable, NotFoundException, Param, ParseIntPipe, Post, Put, Query, Res, UseGuards } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CurrentUser, OfficeOnly, Public } from '../auth/decorators';
import { AuthUser } from '../auth/access';
import { SettingsService } from '../common/settings.service';
import { TestEnvService } from '../common/test-env.service';
import { testAllowsHv } from '../common/test-env';
import { AuditService } from '../common/audit.service';
import { NotifyService } from '../common/notify.service';
import { INACTIVE_STATUSES } from '../common/constants';
import { PICKUP_KIND_LABEL, needsPickup, noPickup, pickupFlowLabel } from '../common/pickup';
import { hvIdOf, parseHvId } from '../common/n8n-api';
import { buoiCode, normalizeN8nRules } from '../common/n8n-jobs';
import { addDays, dateToDb, dbToDate, isDate, nowVN, toMinutes } from '../common/time';
import { tinhOf, GHEP_RUOC_KEY, GhepRuocCfg, KHUNG_RUOC, LatLng, RIDE_STATUS_LABEL, kipGio, normalizeGhepRuoc, parseLatLng, parseRideCode, parseTripCode, pickupTimeFor, rideCode, roadKm, tripCode, validLatLng } from '../common/ghep-ruoc';
import { SanThoPublicService } from '../booking/san-tho-public.service';
import { N8nApiService, N8nKeyGuard, err } from './n8n-api.service';
import { N8nXacNhanService } from './n8n-xac-nhan.service';
import { GHEP_RUOC_JOB, cancelIneligibleRides, pointOut } from './ghep-ruoc-dat.data';
import { RuocEvent, onRuoc } from '../common/ruoc-bus';
import { PickupRideInfo, lessonEndsOf, parsePickupCode, pickupCode, pickupRuocOut } from '../sessions/pickup-info';
import { PickupService } from '../sessions/pickup.service';

const DAT = 'duong_truong';
const dmy = (d: string) => d.split('-').reverse().join('/');
const KHUNG = ['sang', 'chieu', 'toi'];
const ACTIVE = ['cho', 'da_xep'];
const SYS: AuthUser = { accountId: 0, role: 'admin', entityId: 0, name: 'Ghép rước DAT qua Zalo', username: 'n8n', superAdmin: false, modulePermissions: null };
const msgOf = (e: any) => String(e?.response?.message ?? e?.message ?? e);

type Point = { id: number; code: string; name: string; address: string; area: string; province: string; lat: number; lng: number; note: string; active: boolean };

@Injectable()
export class GhepRuocDatService {
  constructor(private prisma: PrismaService, private settings: SettingsService, private testEnv: TestEnvService, private audit: AuditService, private notify: NotifyService,
    private sanTho: SanThoPublicService, private api: N8nApiService, private xacNhan: N8nXacNhanService, private pickup: PickupService) {}

  /* ---------- Cấu hình + điểm đón ---------- */
  async config(): Promise<GhepRuocCfg> { return normalizeGhepRuoc(await this.settings.get(GHEP_RUOC_KEY, null)); }
  async saveConfig(u: AuthUser, b: any) {
    const raw = { ...(await this.config()), ...b };
    const c = b?.trung_tam !== undefined ? parseLatLng(b.trung_tam) : null;
    if (b?.trung_tam !== undefined && String(b.trung_tam ?? '').trim() && !c) throw new BadRequestException('Tọa độ trung tâm không đọc được. Dán link Google Maps hoặc nhập "vĩ độ, kinh độ".');
    if (b?.trung_tam !== undefined) { raw.trungTamLat = c?.lat ?? null; raw.trungTamLng = c?.lng ?? null; }
    const cfg = normalizeGhepRuoc(raw);
    await this.settings.set(u, GHEP_RUOC_KEY, cfg);
    await this.audit.log(u, 'config', 'ghep-ruoc-dat', 0, `Cài đặt ghép rước DAT: ${cfg.bat ? 'bật' : 'tắt'}, bán kính ${cfg.banKinhKm} km`).catch(() => undefined);
    if (['tuKhoaTinh', 'tinhDiemDen', 'diemDenMacDinh'].some((k) => b?.[k] !== undefined)) await capNhatDiemDen(this.prisma, { tatCa: true }).catch(() => undefined);   // bảng từ khóa đổi: buổi tự gán tính lại
    return cfg;
  }
  async points(all = true): Promise<Point[]> { return this.prisma.pickupPoint.findMany({ where: all ? {} : { active: true }, orderBy: [{ active: 'desc' }, { code: 'asc' }] }) as any; }
  async savePoint(u: AuthUser, id: number, b: any) {
    const name = String(b?.ten ?? '').replace(/\s+/g, ' ').trim().slice(0, 160);
    if (!name) throw new BadRequestException('Cần tên điểm đón.');
    const ll = parseLatLng(b?.toa_do) ?? validLatLng(b?.lat, b?.lng);
    if (!ll) throw new BadRequestException('Cần tọa độ điểm đón: dán link Google Maps hoặc nhập "vĩ độ, kinh độ".');
    const cfg = await this.config(), tinh = String(b?.tinh ?? '').replace(/\s+/g, ' ').trim();
    if (tinh && !cfg.tinhDiemDen.includes(tinh)) throw new BadRequestException(`Tỉnh "${tinh}" không có trong danh sách tỉnh điểm đến (Ghép rước DAT → Cài đặt).`);
    const data = { province: tinh, name, address: String(b?.dia_chi ?? '').trim().slice(0, 300), area: String(b?.khu_vuc ?? '').trim().slice(0, 120), note: String(b?.ghi_chu ?? '').trim().slice(0, 300), lat: ll.lat, lng: ll.lng, active: b?.bat === undefined ? true : b.bat === true || b.bat === 'true' || b.bat === '1' };
    let p: any;
    if (id) { if (!(await this.prisma.pickupPoint.findUnique({ where: { id } }))) throw new NotFoundException('Không tìm thấy điểm đón.'); p = await this.prisma.pickupPoint.update({ where: { id }, data }); }
    else {
      const last = await this.prisma.pickupPoint.findMany({ select: { code: true } }), n = Math.max(0, ...last.map((x) => Number(/^DD(\d+)$/.exec(x.code)?.[1] ?? 0))) + 1;
      p = await this.prisma.pickupPoint.create({ data: { ...data, code: `DD${String(n).padStart(2, '0')}` } });
    }
    await this.audit.log(u, id ? 'update' : 'create', 'diem-don', p.id, `${p.code} ${p.name}`).catch(() => undefined);
    return p;
  }

  /* ---------- Học viên + kiểm tra ---------- */
  private async studentOf(q: any, needZalo: boolean) {
    const hv = String(q?.hv_id ?? '').trim().toLowerCase(), id = parseHvId(hv);
    if (!id) throw err(400, 'du_lieu_sai', 'Cần hv_id hợp lệ.');
    const st = await this.prisma.student.findUnique({ where: { id }, select: { id: true, fullName: true, phone: true, status: true, province: true, licenseClass: true, ownerId: true, data: true, homeProvince: true, address: true } });
    if (!st || !testAllowsHv(await this.testEnv.get(), hvIdOf(id))) throw err(404, 'khong_thay_hoc_vien', 'Không tìm thấy học viên.');
    if (needZalo) {
      const z = String(q?.zalo_id ?? '').trim();
      if (!/^\d{5,30}$/.test(z)) throw err(400, 'du_lieu_sai', 'Cần zalo_id (dãy số) để xác minh học viên.');
      const c = await this.prisma.zaloContact.findUnique({ where: { userId: z } });
      if (!c || c.studentId !== st.id) throw err(403, 'chua_xac_thuc_zalo', 'Zalo này chưa gắn với hồ sơ học viên này.');
    }
    return st;
  }
  /** Lý do không được ghép rước DAT ('' = được). */
  private async notAllowed(st: { status: string; province: string | null; data?: unknown }, cfg: GhepRuocCfg): Promise<string> {
    if (!cfg.bat) return 'Trung tâm chưa mở đăng ký rước khi học DAT qua Zalo. Quý học viên liên hệ trung tâm để được hỗ trợ.';
    if (INACTIVE_STATUSES.includes(st.status)) return 'Hồ sơ đang bảo lưu, nghỉ hoặc đã lưu trữ nên chưa xếp rước được.';
    if (noPickup(st.data)) return 'Hồ sơ của Quý học viên ghi tự đi, không có rước. Cần rước xin liên hệ trung tâm để cập nhật.';
    if (needsPickup(st.province)) return 'Học viên đăng ký ở văn phòng tỉnh học DAT tại nơi đăng ký nên không có rước DAT. Trung tâm vẫn rước khi học sân thô, cảm ứng và đi thi.';
    return '';
  }
  /** Thành viên (người học) của buổi. */
  private membersOf(s: { studentId: number | null; participants: { studentId: number; kind: string }[] }) { return [...new Set([...(s.studentId ? [s.studentId] : []), ...s.participants.filter((p) => p.kind === 'participant').map((p) => p.studentId)])]; }

  /**
   * Các chuyến rước có thể chọn cho một học viên: buổi DAT của chính học viên (chưa có rước) và buổi DAT ghép mới có 1 người cùng hạng.
   * Mỗi buổi gợi ý điểm đón gần học viên nhất (trong bán kính); staff = true trả cả buổi không kịp giờ (kèm lý do) và tối đa 3 điểm đón.
   */
  async trips(st: { id: number; licenseClass: string | null }, loc: LatLng | null, o: { ngay?: string; khung?: string; linhHoat?: boolean; staff?: boolean; skipRideId?: number } = {}) {
    const cfg = await this.config(), now = nowVN(), today = now.date;
    const own = await this.prisma.session.findMany({ where: { type: 'Thực hành', category: DAT, date: { gte: dateToDb(today) }, OR: [{ studentId: st.id }, { participants: { some: { studentId: st.id, kind: 'participant' } } }] }, select: { id: true, date: true } });
    let from: string, to: string;
    if (o.ngay) { from = o.linhHoat ? addDays(o.ngay, -1) : o.ngay; to = o.linhHoat ? addDays(o.ngay, 1) : o.ngay; }
    else if (own.length) { const ds = own.map((s) => dbToDate(s.date)).sort(); from = ds[0]; to = ds[ds.length - 1]; }
    else { const w = await this.sanTho.windowOf(DAT, today); from = w.from; to = w.until; }
    if (from < today) from = today;
    if (to < from) return [] as any[];
    const rows = await this.prisma.session.findMany({
      where: { type: 'Thực hành', category: DAT, date: { gte: dateToDb(from), lte: dateToDb(to) }, teacherId: { not: null }, vehicleId: { not: null }, attendance: { none: {} } },
      include: { teacher: { select: { fullName: true, phone: true } }, vehicle: { select: { plateNumber: true } }, participants: { select: { studentId: true, kind: true } }, datRides: { where: { status: { in: ACTIVE } }, select: { id: true, studentId: true } } },
      orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
    });
    const pts = (await this.points(false)).map((p) => ({ p, km: loc ? roadKm(loc, p, cfg) : 0 })).filter((x) => !loc || x.km <= cfg.banKinhKm).sort((a, b) => a.km - b.km);
    if (!pts.length) return [];
    const memberClass = new Map<number, string | null>();
    const classOf = async (id: number) => { if (!memberClass.has(id)) memberClass.set(id, (await this.prisma.student.findUnique({ where: { id }, select: { licenseClass: true } }))?.licenseClass ?? null); return memberClass.get(id); };
    const mine = await this.prisma.session.findMany({ where: { date: { gte: dateToDb(from), lte: dateToDb(to) }, OR: [{ studentId: st.id }, { participants: { some: { studentId: st.id, kind: { in: ['participant', 'guest'] } } } }] }, select: { id: true, date: true, startTime: true, endTime: true } });
    const out: any[] = [];
    for (const s of rows) {
      const d = dbToDate(s.date);
      if (d === today && toMinutes(s.startTime) <= now.minutes) continue;
      if (o.khung && KHUNG_RUOC[o.khung] && !KHUNG_RUOC[o.khung](s.startTime)) continue;
      const mem = this.membersOf(s), isOwn = mem.includes(st.id);
      if (s.datRides.some((r) => r.id !== o.skipRideId && (r.studentId === st.id || !isOwn))) continue;   // buổi đã có người được rước (hoặc chính học viên đã có rước ở buổi này)
      if (!isOwn) {
        if (mem.length !== 1 || (await classOf(mem[0])) !== st.licenseClass) continue;   // chỉ buổi ghép mới có 1 người cùng hạng
        if (mine.some((m) => dbToDate(m.date) === d && toMinutes(m.startTime) < toMinutes(s.endTime) && toMinutes(s.startTime) < toMinutes(m.endTime))) continue;   // trùng giờ học viên đang có
      }
      const block = isOwn ? '' : await this.sanTho.weekBlock(st.id, DAT, d);
      if (block && !o.staff) continue;
      if (!isOwn && !o.staff && !(await this.sanTho.vaoDuocBuoiDat(st.id, s))) continue;   // thầy nghỉ, xe hết hạn, trùng lịch…: lúc đặt sẽ bị từ chối nên không mời
      /* Chỉ ghép cùng tỉnh: điểm đón phải cùng tỉnh với điểm đến của buổi (trống = tỉnh mặc định). Trang nhân viên vẫn hiện buổi khác tỉnh, kèm cảnh báo. */
      const dest = tinhOf(s.destination, cfg), same = pts.filter((x) => tinhOf(x.p.province, cfg) === dest);
      if (!same.length && !o.staff) continue;
      const khacTinh = !same.length ? `Điểm đến của buổi là ${dest}, không có điểm đón cùng tỉnh gần học viên.` : '';
      const opts = [];
      for (const x of (same.length ? same : pts).slice(0, o.staff ? 3 : 1)) {
        const pt = pickupTimeFor(s.startTime, s.endTime, x.p, cfg);
        if (!pt) continue;
        const k = kipGio({ ngay: d, gioDon: pt.gioDon, kmHocVien: x.km, nowDate: today, nowMin: now.minutes }, cfg);
        opts.push({ diem: x.p, km: x.km, gioDon: pt.gioDon, phutDi: loc ? k.phutDi : 0, kip: k.kip && !khacTinh, lyDo: [khacTinh, k.lyDo].filter(Boolean).join(' ') });
      }
      const best = opts.find((x) => x.kip) ?? opts[0];
      if (!best || (!best.kip && !o.staff)) continue;
      out.push({
        diem_den: dest, ma_chuyen: tripCode(s.id, best.diem.code), ma_buoi: buoiCode('dat', hvIdOf(st.id), d, s.startTime), ngay: d, bat_dau: s.startTime, ket_thuc: (await lessonEndsOf(this.prisma, [s])).get(s.id)?.ket_thuc ?? s.endTime,
        gio_don: best.gioDon, diem_don: pointOut(best.diem, cfg.diemDenMacDinh), khoang_cach_km: best.km, phut_di_chuyen: best.phutDi, kip_gio: best.kip,
        giao_vien: s.teacher?.fullName ?? '', sdt_giao_vien: s.teacher?.phone ?? '', xe: s.vehicle?.plateNumber ?? '', con_cho: isOwn ? 0 : 2 - mem.length, can_dat_buoi: !isOwn,
        ...(o.staff ? { session_id: s.id, ly_do: [best.lyDo, block].filter(Boolean).join(' '), diem_khac: opts.map((x) => ({ point_id: x.diem.id, ma: x.diem.code, ten: x.diem.name, khoang_cach_km: x.km, gio_don: x.gioDon, kip_gio: x.kip, ly_do: x.lyDo })) } : {}),
      });
    }
    return out.sort((a, b) => `${a.ngay} ${a.bat_dau}`.localeCompare(`${b.ngay} ${b.bat_dau}`) || a.khoang_cach_km - b.khoang_cach_km).slice(0, o.staff ? 30 : 10);
  }

  /** Rước đã xếp mà buổi DAT bị hủy / học viên không còn trong buổi: quay về Chờ để nhân viên xếp lại. */
  async syncStale(studentId?: number) {
    await cancelIneligibleRides(this.prisma);   // hồ sơ đổi sang văn phòng tỉnh / Không rước: hủy yêu cầu đang chờ
    const rows = await this.prisma.datRide.findMany({ where: { status: 'da_xep', ...(studentId ? { studentId } : {}) }, include: { session: { include: { participants: { select: { studentId: true, kind: true } } } } } });
    for (const r of rows) {
      if (r.session && this.membersOf(r.session).includes(r.studentId)) continue;
      await this.prisma.datRide.update({ where: { id: r.id }, data: { status: 'cho', sessionId: null, ghiChu: `${r.ghiChu ? r.ghiChu + ' · ' : ''}Buổi DAT đã hủy hoặc đổi, cần xếp lại`.slice(0, 500) } });
    }
  }

  /* ---------- API cho n8n ---------- */
  /** R1: tìm chuyến rước. */
  async tim(q: any) {
    const st = await this.studentOf(q, true), cfg = await this.config(), loc = validLatLng(q?.lat, q?.lng);
    if (!loc) throw err(400, 'du_lieu_sai', 'Cần lat, lng (vị trí học viên).');
    const ngay = String(q?.ngay ?? '').trim(), khung = String(q?.khung ?? '').trim();
    if (ngay && !isDate(ngay)) throw err(400, 'du_lieu_sai', 'ngay phải có dạng YYYY-MM-DD.');
    if (khung && !KHUNG.includes(khung)) throw err(400, 'du_lieu_sai', 'khung chỉ nhận sang, chieu hoặc toi.');
    const no = await this.notAllowed(st, cfg);
    if (no) return { ok: true, duoc_ruoc: false, ly_do_khong: no, ...noiOChoN8n(st, cfg), chuyen: [] };
    await this.syncStale(st.id);
    const chuyen = await this.trips(st, loc, { ngay: ngay || undefined, khung: khung || undefined });
    // Chưa có buổi DAT nào và chưa mở đăng ký DAT: báo lý do thay vì "không có chuyến"
    if (!chuyen.length) { const why = await this.sanTho.n8nIneligible(st.id, DAT); if (why) return { ok: true, duoc_ruoc: false, ly_do_khong: why, ...noiOChoN8n(st, cfg), chuyen: [] }; }
    return { ok: true, duoc_ruoc: true, ly_do_khong: '', ...noiOChoN8n(st, cfg), chuyen };
  }

  /** R2: tạo (hoặc cập nhật) yêu cầu chờ ghép rước. */
  async cho(b: any) {
    const st = await this.studentOf(b, true), cfg = await this.config(), loc = validLatLng(b?.lat, b?.lng);
    if (!loc) throw err(400, 'du_lieu_sai', 'Cần lat, lng (vị trí học viên).');
    const ngay = String(b?.ngay ?? '').trim(), khung = String(b?.khung ?? '').trim();
    if (ngay && !isDate(ngay)) throw err(400, 'du_lieu_sai', 'ngay phải có dạng YYYY-MM-DD.');
    if (khung && !KHUNG.includes(khung)) throw err(400, 'du_lieu_sai', 'khung chỉ nhận sang, chieu hoặc toi.');
    const no = await this.notAllowed(st, cfg);
    if (no) return { ok: false, ma_loi: 'khong_duoc_ruoc', ly_do: no };
    const data = { lat: loc.lat, lng: loc.lng, viTri: String(b?.ten_vi_tri ?? '').trim().slice(0, 200), ngay: ngay ? dateToDb(ngay) : null, khung, ghiChu: String(b?.ghi_chu ?? '').trim().slice(0, 500), nguon: 'zalo' };
    const old = await this.prisma.datRide.findFirst({ where: { studentId: st.id, status: 'cho', ngay: ngay ? dateToDb(ngay) : null, khung } });
    const r = old ? await this.prisma.datRide.update({ where: { id: old.id }, data }) : await this.prisma.datRide.create({ data: { studentId: st.id, status: 'cho', ...data } });
    await this.audit.log(SYS, old ? 'update' : 'create', 'ghep-ruoc-dat', r.id, `${st.fullName} chờ ghép rước DAT${ngay ? ' ngày ' + dmy(ngay) : ''}${khung ? ' (' + khung + ')' : ''}`).catch(() => undefined);
    return { ok: true, ma_yeu_cau: rideCode(r.id), cap_nhat: !!old };
  }

  /** R3: học viên chọn chuyến. */
  async chon(b: any) {
    const st = await this.studentOf(b, true), cfg = await this.config();
    const no = await this.notAllowed(st, cfg);
    if (no) return { ok: false, ma_loi: 'khong_duoc_chon', ly_do: no, ...noiOChoN8n(st, cfg) };
    const t = parseTripCode(b?.ma_chuyen);
    if (!t) throw err(400, 'du_lieu_sai', 'ma_chuyen không hợp lệ.');
    const code = String(b?.ma_diem_don ?? t.pointCode).trim().toUpperCase();
    const point = await this.prisma.pickupPoint.findFirst({ where: { code, active: true } });
    const s = await this.prisma.session.findUnique({ where: { id: t.sessionId }, include: { participants: { select: { studentId: true, kind: true } } } });
    if (!point || !s || s.category !== DAT) return { ok: false, ma_loi: 'khong_tim_thay', ly_do: 'Không tìm thấy chuyến rước này. Quý học viên chọn lại chuyến khác nhé.' };
    return { ...(await this.assign(st, s, point, { nguon: 'hoc_vien_chon', by: 0, loc: validLatLng(b?.lat, b?.lng) })), ...noiOChoN8n(st, cfg) };
  }

  /**
   * Xếp học viên vào một buổi DAT với điểm đón: chưa có trong buổi thì đặt luôn buổi (luật đặt DAT); lưu rước; báo thầy; gửi webhook W1.
   * rideId: yêu cầu đang chờ do nhân viên xếp; gioDon: giờ nhân viên sửa tay.
   */
  private async assign(st: { id: number; fullName: string; licenseClass: string | null }, s: any, point: any, o: { nguon: string; by: number; loc?: LatLng | null; rideId?: number; gioDon?: string }) {
    const cfg = await this.config(), now = nowVN(), d = dbToDate(s.date);
    if (d < now.date || (d === now.date && toMinutes(s.startTime) <= now.minutes)) return { ok: false, ma_loi: 'khong_kip_gio', ly_do: 'Buổi này đã bắt đầu.' };
    if (o.nguon === 'hoc_vien_chon' && tinhOf(point.province, cfg) !== tinhOf(s.destination, cfg)) return { ok: false, ma_loi: 'khong_duoc_chon', ly_do: 'Chuyến này không đi qua khu vực điểm đón đã chọn. Quý học viên chọn chuyến khác nhé.' };
    const pt = pickupTimeFor(s.startTime, s.endTime, point, cfg);
    if (!pt && !o.gioDon) return { ok: false, ma_loi: 'khong_kip_gio', ly_do: 'Buổi này quá ngắn để đi đón.' };
    const gioDon = o.gioDon || pt!.gioDon;
    const prev = o.rideId ? await this.prisma.datRide.findUnique({ where: { id: o.rideId } }) : null;
    const old = prev ?? (await this.prisma.datRide.findFirst({ where: { studentId: st.id, status: 'cho' }, orderBy: { id: 'desc' } }));
    const loc = o.loc ?? (old?.lat != null && old?.lng != null ? { lat: old.lat, lng: old.lng } : null);   // n8n không gửi vị trí: dùng vị trí của yêu cầu chờ
    const km = loc ? roadKm(loc, point, cfg) : null;
    const k = kipGio({ ngay: d, gioDon, kmHocVien: km ?? 0, nowDate: now.date, nowMin: now.minutes }, cfg);
    if (!k.kip && o.nguon === 'hoc_vien_chon') return { ok: false, ma_loi: 'khong_kip_gio', ly_do: k.lyDo };
    const taken = await this.prisma.datRide.findFirst({ where: { sessionId: s.id, status: { in: ACTIVE }, studentId: { not: st.id } } });
    const mem = this.membersOf(s);
    if (!mem.includes(st.id)) {
      if (taken || mem.length >= 2) return { ok: false, ma_loi: 'het_cho', ly_do: 'Chuyến này đã đủ người. Quý học viên chọn chuyến khác nhé.' };
      try { await this.sanTho.joinDatSession(st.id, s.id); }
      catch (e) { if (e instanceof HttpException && e.getStatus() < 500) { const m = msgOf(e); return { ok: false, ma_loi: /hết chỗ|đủ người/.test(m) ? 'het_cho' : 'khong_duoc_chon', ly_do: m }; } throw e; }
    }
    const data = { status: 'da_xep', sessionId: s.id, pointId: point.id, gioDon, khoangCach: km, nguon: o.nguon, xepLuc: new Date(), xepBoi: o.by, traLoi: '', traLoiLuc: null, traLoiGhiChu: '' };
    const wasSame = !!old && old.status === 'da_xep' && old.sessionId === s.id;
    const r = old ? await this.prisma.datRide.update({ where: { id: old.id }, data: { ...data, ...(loc && old.lat == null ? { lat: loc.lat, lng: loc.lng } : {}) } }) : await this.prisma.datRide.create({ data: { studentId: st.id, ...data, lat: loc?.lat ?? null, lng: loc?.lng ?? null, ngay: dateToDb(d) } });
    if (s.teacherId) await this.notify.send('giao_vien', s.teacherId, 'schedule', 'Đón học viên khi chạy DAT', `Buổi DAT ${dmy(d)} ${s.startTime}–${s.endTime}: đón ${st.fullName} lúc ${gioDon} tại ${point.name}${point.address ? ' (' + point.address + ')' : ''}. Km quãng đi đón tính cho học viên đang lái, không tính cho học viên được đón.`, `ghep-ruoc-${r.id}-${Date.now()}`).catch(() => false);
    await this.audit.log(SYS, 'update', 'ghep-ruoc-dat', r.id, `${rideCode(r.id)} xếp ${st.fullName} vào buổi DAT ${dmy(d)} ${s.startTime}, đón ${gioDon} tại ${point.code}`).catch(() => undefined);
    await this.webhook(r.id, wasSame ? 'da_sua' : 'da_xep', o.nguon === 'hoc_vien_chon' ? 'hoc_vien_chon' : 'nhan_vien');
    return { ok: true, ma_ghep: rideCode(r.id), ...(await this.rideOut(r.id)) };
  }

  /** R4: học viên trả lời tin "Đã có chuyến rước". */
  async traLoi(b: any) {
    const xr = parsePickupCode(b?.ma_ghep);
    if (xr) {   // rước học viên tỉnh (trang Chờ xếp rước): dong_y | doi_diem_don | doi_gio | khong_di
      const st = await this.studentOf(b, false), tl = String(b?.tra_loi ?? '');
      if (!['dong_y', 'doi_diem_don', 'doi_gio', 'khong_di'].includes(tl)) throw err(400, 'du_lieu_sai', 'tra_loi chỉ nhận dong_y, doi_diem_don, doi_gio hoặc khong_di.');
      const r = await this.pickup.studentReply(xr, st.id, tl, String(b?.ly_do ?? '').trim());
      if (r.ma_loi === 'khong_tim_thay') throw err(404, 'khong_tim_thay', r.ly_do ?? 'Không tìm thấy chuyến rước này.');
      return { ...r, ma_ghep: pickupCode(xr) };
    }
    const st = await this.studentOf(b, true), id = parseRideCode(b?.ma_ghep), tl = String(b?.tra_loi ?? '');
    if (!['dong_y', 'doi_diem_don', 'khong_di'].includes(tl)) throw err(400, 'du_lieu_sai', 'tra_loi chỉ nhận dong_y, doi_diem_don hoặc khong_di.');
    const r = id ? await this.prisma.datRide.findUnique({ where: { id }, include: { session: { select: { teacherId: true, date: true, startTime: true } } } }) : null;
    if (!r || r.studentId !== st.id) throw err(404, 'khong_tim_thay', 'Không tìm thấy chuyến rước này.');
    if (r.status !== 'da_xep') return { ok: false, ma_loi: 'khong_doi_duoc', ly_do: `Chuyến rước đang ở trạng thái "${RIDE_STATUS_LABEL[r.status] ?? r.status}".`, trang_thai: r.status };
    const note = String(b?.ly_do ?? '').trim().slice(0, 300), base = { traLoi: tl, traLoiLuc: new Date(), traLoiGhiChu: note };
    const when = r.session ? `${dmy(dbToDate(r.session.date))} ${r.session.startTime}` : '';
    if (tl === 'dong_y') await this.prisma.datRide.update({ where: { id }, data: base });
    else if (tl === 'doi_diem_don') {
      await this.prisma.datRide.update({ where: { id }, data: { ...base, status: 'cho', pointId: null, gioDon: '', ghiChu: `${r.ghiChu ? r.ghiChu + ' · ' : ''}Học viên xin đổi điểm đón${note ? ': ' + note : ''}`.slice(0, 500) } });   // giữ buổi DAT, chờ nhân viên chọn điểm đón khác
      if (st.ownerId) await this.notify.send('sap_lich', st.ownerId, 'schedule', 'Học viên xin đổi điểm đón', `${st.fullName} xin đổi điểm đón buổi DAT ${when}${note ? ': ' + note : ''}. Xem trang Ghép rước DAT.`, `ghep-ruoc-doi-${id}-${Date.now()}`).catch(() => false);
    } else {
      await this.prisma.datRide.update({ where: { id }, data: { ...base, status: 'tu_choi' } });   // giữ buổi DAT (học viên tự đến); muốn hủy buổi thì dùng luồng tự hủy
      if (r.session?.teacherId) await this.notify.send('giao_vien', r.session.teacherId, 'schedule', 'Không đón học viên nữa', `${st.fullName} báo không cần đón buổi DAT ${when}. Học viên vẫn giữ buổi học.`, `ghep-ruoc-khong-${id}-${Date.now()}`).catch(() => false);
      if (st.ownerId) await this.notify.send('sap_lich', st.ownerId, 'schedule', 'Học viên không đi rước nữa', `${st.fullName} báo không cần đón buổi DAT ${when}${note ? ' (' + note + ')' : ''}.`, `ghep-ruoc-khong-o-${id}-${Date.now()}`).catch(() => false);
    }
    return { ok: true, ma_ghep: rideCode(id), trang_thai: tl === 'dong_y' ? 'da_xep' : tl === 'doi_diem_don' ? 'cho' : 'tu_choi', giu_buoi_dat: true };
  }

  /* ---------- Dữ liệu chung ---------- */
  async rideOut(id: number) {
    const r = await this.prisma.datRide.findUnique({ where: { id }, include: { point: true, session: { include: { teacher: { select: { fullName: true, phone: true } }, vehicle: { select: { plateNumber: true } } } } } });
    if (!r) return {};
    return {
      trang_thai: r.status, trang_thai_ten: RIDE_STATUS_LABEL[r.status] ?? r.status, ngay: r.session ? dbToDate(r.session.date) : r.ngay ? dbToDate(r.ngay) : null, khung: r.khung || null,
      gio_don: r.gioDon || null, diem_don: r.point ? pointOut(r.point as any, (await this.config()).diemDenMacDinh) : null, khoang_cach_km: r.khoangCach,
      buoi: r.session ? { diem_den: tinhOf(r.session.destination, await this.config()), ma_buoi: buoiCode('dat', hvIdOf(r.studentId), dbToDate(r.session.date), r.session.startTime), ngay: dbToDate(r.session.date), bat_dau: r.session.startTime, ket_thuc: r.session.endTime, giao_vien: r.session.teacher?.fullName ?? '', sdt_giao_vien: r.session.teacher?.phone ?? '', xe: r.session.vehicle?.plateNumber ?? '' } : null,
      tra_loi: r.traLoi || null,
    };
  }
  /** Cho API tóm tắt hồ sơ: yêu cầu đang chờ và chuyến đã xếp (từ hôm nay). */
  async summary(studentId: number) {
    await this.syncStale(studentId);
    const today = dateToDb(nowVN().date);
    const rows = await this.prisma.datRide.findMany({ where: { studentId, status: { in: ACTIVE }, OR: [{ session: { date: { gte: today } } }, { sessionId: null, OR: [{ ngay: null }, { ngay: { gte: today } }] }] }, orderBy: { id: 'asc' }, select: { id: true } });
    return Promise.all(rows.map(async (r) => ({ ma_ghep: rideCode(r.id), ...(await this.rideOut(r.id)) })));
  }
  async infoForN8n() {
    const c = await this.config();
    return { bat: c.bat, ban_kinh_toi_da_km: c.banKinhKm, phut_du_phong: c.phutDuPhong, toc_do_km_h: c.tocDo, toc_do_lien_tinh_km_h: c.tocDoXa, nguong_lien_tinh_km: c.nguongXaKm, so_gio_cho_canh_bao: c.gioCanhBao, tinh_diem_den: c.tinhDiemDen, diem_den_mac_dinh: c.diemDenMacDinh, diem_don: (await this.points(false)).map((p) => pointOut(p, c.diemDenMacDinh)) };
  }

  /** W1: báo n8n đã xếp / sửa / hủy (dùng hàng đợi gửi của tin xác nhận lịch: thử lại, hết cách thì vào API 1). Chỉ khi bật loại tin "ghep_ruoc". */
  async webhook(rideId: number, hanhDong: 'da_xep' | 'da_sua' | 'da_huy', nguon: 'nhan_vien' | 'hoc_vien_chon') {
    const rules = normalizeN8nRules(await this.settings.get('n8n_rules', null));
    if (!rules.loaiBat[GHEP_RUOC_JOB]) return;
    const r = await this.prisma.datRide.findUnique({ where: { id: rideId }, include: { student: { select: { id: true, fullName: true, phone: true } } } });
    if (!r) return;
    const hv = hvIdOf(r.studentId);
    if (!(await this.testEnv.duocGuiMot(r.studentId))) return;
    const o: any = await this.rideOut(rideId), zalo = await this.prisma.zaloContact.findFirst({ where: { studentId: r.studentId, following: true }, orderBy: [{ lastInteractAt: 'desc' }, { id: 'desc' }], select: { userId: true } });
    const suffix = Date.now().toString(36).slice(-5), maViec = `${GHEP_RUOC_JOB}:${hv}:${rideCode(rideId).replace('-', '')}-${hanhDong}-${suffix}`;
    const payload = { request_id: `gr-${hanhDong}-${hv}-${rideId}-${suffix}`, ma_viec: maViec, loai: GHEP_RUOC_JOB, kieu: 'ghep_ruoc_dat', hanh_dong: hanhDong, nguon, kenh_gui: rules.kenhGui[GHEP_RUOC_JOB] ?? 'chi_oa', ma_ghep: rideCode(rideId), hv_id: hv, ho_ten: r.student.fullName, zalo_id: zalo?.userId ?? '', sdt: r.student.phone ?? '',
      ngay: o.ngay, gio_don: o.gio_don ?? '', bat_dau: o.buoi?.bat_dau ?? '', ket_thuc: o.buoi?.ket_thuc ?? '', diem_don: o.diem_don, giao_vien: o.buoi?.giao_vien ?? '', sdt_giao_vien: o.buoi?.sdt_giao_vien ?? '', xe: o.buoi?.xe ?? '', ghi_chu: '' };
    const row = await this.prisma.xacNhanLich.create({ data: { maViec, studentId: r.studentId, suKien: GHEP_RUOC_JOB, nguon: nguon === 'hoc_vien_chon' ? 'zalo' : 'nhan_vien', payload: payload as any, status: 'cho', nextAt: new Date() } });
    await this.xacNhan.send(row.id);
  }

  onModuleInit() { onRuoc((e) => void this.webhookTinh(e).catch(() => undefined)); }
  onApplicationShutdown() { onRuoc(null); }

  /**
   * W1 cho rước học viên văn phòng tỉnh (trang "Chờ xếp rước": rước đi học sân thô / cảm ứng / thi bằng buổi DAT có sẵn), cùng webhook và cùng dạng
   * với ghép rước DAT, `kieu: "xep_ruoc_tinh"`. Không có tên, SĐT học viên đang lái DAT. Chỉ khi bật loại tin "ghep_ruoc".
   */
  async webhookTinh(e: RuocEvent) {
    const rules = normalizeN8nRules(await this.settings.get('n8n_rules', null));
    if (!rules.loaiBat[GHEP_RUOC_JOB]) return;
    const sid = e.info?.studentId ?? e.hoi?.studentId ?? 0, hv = hvIdOf(sid);
    if (!sid || !(await this.testEnv.duocGuiMot(sid))) return;
    const st = await this.prisma.student.findUnique({ where: { id: sid }, select: { fullName: true, phone: true } });
    if (!st) return;
    const zalo = await this.prisma.zaloContact.findFirst({ where: { studentId: sid, following: true }, orderBy: [{ lastInteractAt: 'desc' }, { id: 'desc' }], select: { userId: true } });
    const suffix = Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 4), base = { loai: GHEP_RUOC_JOB, nguon: 'nhan_vien', kenh_gui: rules.kenhGui[GHEP_RUOC_JOB] ?? 'chi_oa', hv_id: hv, ho_ten: st.fullName, zalo_id: zalo?.userId ?? '', sdt: st.phone ?? '' };
    let maViec: string, payload: Record<string, unknown>;
    if (e.hanhDong === 'hoi' && e.hoi) {   // chặng về không có chuyến trong ngày: hỏi học viên về hôm sau hay tự về
      const h = e.hoi, code = pickupCode(h.returnId);
      maViec = `${GHEP_RUOC_JOB}:${hv}:${code.replace('-', '')}-ve-hoi_ve_sau-${suffix}`;
      const loai = h.kind === 'cam_ung' ? 'cam_ung' : 'san_tho';
      payload = { request_id: `xr-hoi_ve_sau-${hv}-${h.returnId}-${suffix}`, ma_viec: maViec, kieu: 'hoi_ve_sau', hanh_dong: 'hoi', ...base, ma_ghep: h.diId ? pickupCode(h.diId) : null, ma_ghep_ve: code,
        buoi_hoc: { ma_buoi: buoiCode(loai, hv, h.ngayHoc, h.batDau || '00:00'), loai, ngay: h.ngayHoc, bat_dau: h.batDau, ket_thuc: h.ketThuc }, lua_chon: ['ve_hom_sau', 'tu_ve'], hom_sau_co_hoc: h.homSauCoHoc || null, ghi_chu: '' };
    } else if (e.info) {
      const x = e.info, code = pickupCode(x.id);
      maViec = `${GHEP_RUOC_JOB}:${hv}:${code.replace('-', '')}-${x.maMoi ? x.chieu + '-' : ''}${e.hanhDong}-${suffix}`;   // yêu cầu tạo sau đợt 2: có hậu tố chặng
      payload = { request_id: `xr-${e.hanhDong}-${hv}-${x.id}-${suffix}`, ma_viec: maViec, hanh_dong: e.hanhDong, ...base, buoi_hoc: await this.buoiHocOf(x), ...pickupRuocOut(x), ghi_chu: '' };
    } else return;
    const nextAt = new Date(Date.now() + Math.max(0, e.delayMs ?? 0));
    const row = await this.prisma.xacNhanLich.create({ data: { maViec, studentId: sid, suKien: GHEP_RUOC_JOB, nguon: 'nhan_vien', payload: payload as any, status: 'cho', nextAt } });
    if (!e.delayMs) await this.xacNhan.send(row.id);   // gửi chậm: bộ gửi lại định kỳ sẽ gửi khi tới giờ
  }
  /** Buổi học được rước tới (sân thô / cảm ứng / thi). */
  async buoiHocOf(x: PickupRideInfo) {
    const hv = hvIdOf(x.studentId);
    if (x.kind === 'thi') {
      const e = await this.prisma.examSession.findUnique({ where: { id: x.sourceId } }), gio = /^\d{2}:\d{2}$/.test(String((e?.data as any)?.gio ?? '')) ? String((e!.data as any).gio) : '';
      return { ma_buoi: buoiCode('thi', hv, x.ngayHoc, gio || '00:00'), loai: 'thi', ngay: x.ngayHoc, bat_dau: gio, ket_thuc: '', dia_diem: e?.location ?? '' };
    }
    const s = await this.prisma.session.findUnique({ where: { id: x.sourceId }, select: { startTime: true, endTime: true } }), loai = x.kind === 'cam_ung' ? 'cam_ung' : 'san_tho';
    return { ma_buoi: s ? buoiCode(loai, hv, x.ngayHoc, s.startTime) : '', loai, ngay: x.ngayHoc, bat_dau: s?.startTime ?? '', ket_thuc: s?.endTime ?? '' };
  }

  /** Trang chi tiết học viên: nơi đăng ký, có rước hay không, luồng rước, các chuyến ghép rước DAT và các lượt rước sân thô / cảm ứng / thi. */
  async studentPanel(id: number) {
    const st = await this.prisma.student.findUnique({ where: { id }, select: { id: true, province: true, data: true, homeProvince: true, address: true, pickupSpot: true, pickupLat: true, pickupLng: true, pickupSpotAt: true } });
    if (!st) throw new NotFoundException('Không tìm thấy học viên.');
    await this.syncStale(id);
    const rides = await this.prisma.datRide.findMany({ where: { studentId: id }, orderBy: { id: 'desc' }, take: 30, select: { id: true, createdAt: true, viTri: true } });
    const pk = await this.prisma.pickupRequest.findMany({ where: { studentId: id }, orderBy: [{ date: 'desc' }, { id: 'desc' }], take: 30, include: { datSession: { include: { teacher: { select: { fullName: true, phone: true } }, vehicle: { select: { plateNumber: true } } } } } });
    return {
      noi_dang_ky: needsPickup(st.province) ? String(st.province) : 'Cần Thơ', ruoc: noPickup(st.data) ? 'khong' : 'co', luong: pickupFlowLabel(st.province, st.data), ...noiOChoN8n(st, await this.config()), vi_tri_don: viTriDonOut(st),
      ghep_ruoc_dat: await Promise.all(rides.map(async (r) => ({ ma_ghep: rideCode(r.id), tao_luc: r.createdAt, vi_tri: r.viTri, ...(await this.rideOut(r.id)) }))),
      ruoc_tinh: pk.map((p) => ({ loai: PICKUP_KIND_LABEL[p.kind as keyof typeof PICKUP_KIND_LABEL] ?? p.kind, ngay: dbToDate(p.date), noi_dung: p.label, dia_chi_don: p.address ?? '', ghi_chu: p.note ?? '',
        buoi_dat: p.datSession ? { ngay: dbToDate(p.datSession.date), bat_dau: p.datSession.startTime, ket_thuc: p.datSession.endTime, giao_vien: p.datSession.teacher?.fullName ?? '', sdt_giao_vien: p.datSession.teacher?.phone ?? '', xe: p.datSession.vehicle?.plateNumber ?? '' } : null })),
    };
  }

  /* ---------- Trang CMS "Ghép rước DAT" ---------- */
  async list(tab: string) {
    await this.syncStale();
    const status = tab === 'da_xep' ? ['da_xep'] : tab === 'khac' ? ['tu_choi', 'huy'] : ['cho'];
    const rows = await this.prisma.datRide.findMany({ where: { status: { in: status }, ...(tab === 'khac' ? { updatedAt: { gte: new Date(Date.now() - 30 * 86400e3) } } : {}) }, include: { student: { select: { id: true, fullName: true, phone: true, licenseClass: true, profileCode: true } } }, orderBy: tab === 'cho' ? { createdAt: 'asc' } : { updatedAt: 'desc' }, take: 300 });
    return Promise.all(rows.map(async (r) => ({ id: r.id, ma_ghep: rideCode(r.id), hoc_vien: { id: r.student.id, hv_id: hvIdOf(r.student.id), ho_ten: r.student.fullName, sdt: r.student.phone ?? '', hang: r.student.licenseClass ?? '', ma_ho_so: r.student.profileCode ?? '' },
      vi_tri: r.viTri, lat: r.lat, lng: r.lng, ngay_muon: r.ngay ? dbToDate(r.ngay) : null, khung_muon: r.khung || null, ghi_chu: r.ghiChu, nguon: r.nguon, cho_gio: Math.floor((Date.now() - r.createdAt.getTime()) / 3600e3), tao_luc: r.createdAt, tra_loi_ghi_chu: r.traLoiGhiChu, ...(await this.rideOut(r.id)) })));
  }
  async suggest(id: number, linhHoat: boolean) {
    const r = await this.prisma.datRide.findUnique({ where: { id }, include: { student: { select: { id: true, licenseClass: true } } } });
    if (!r) throw new NotFoundException('Không tìm thấy yêu cầu.');
    const loc = r.lat != null && r.lng != null ? { lat: r.lat, lng: r.lng } : null;
    return { items: await this.trips(r.student, loc, { ngay: r.ngay ? dbToDate(r.ngay) : undefined, khung: r.khung || undefined, linhHoat, staff: true, skipRideId: r.id }) };
  }
  async staffAssign(u: AuthUser, id: number, b: any) {
    const r = await this.prisma.datRide.findUnique({ where: { id }, include: { student: { select: { id: true, fullName: true, licenseClass: true, status: true, province: true } } } });
    if (!r) throw new NotFoundException('Không tìm thấy yêu cầu.');
    if (!['cho', 'da_xep'].includes(r.status)) throw new BadRequestException('Yêu cầu này đã hủy hoặc học viên đã từ chối.');
    const s = await this.prisma.session.findUnique({ where: { id: Number(b?.sessionId) || 0 }, include: { participants: { select: { studentId: true, kind: true } } } });
    const point = await this.prisma.pickupPoint.findUnique({ where: { id: Number(b?.pointId) || 0 } });
    if (!s || s.category !== DAT) throw new BadRequestException('Chưa chọn buổi DAT.');
    if (!point || !point.active) throw new BadRequestException('Chưa chọn điểm đón.');
    const gio = String(b?.gioDon ?? '').trim();
    if (gio && !/^([01]\d|2[0-3]):[0-5]\d$/.test(gio)) throw new BadRequestException('Giờ đón phải có dạng HH:MM.');
    const out: any = await this.assign(r.student, s, point, { nguon: 'nhan_vien', by: u.entityId, rideId: id, gioDon: gio || undefined });
    if (!out.ok) throw new BadRequestException(out.ly_do);
    return out;
  }
  async staffCancel(u: AuthUser, id: number, b: any) {
    const r = await this.prisma.datRide.findUnique({ where: { id }, include: { student: { select: { fullName: true } }, session: { select: { teacherId: true, date: true, startTime: true } } } });
    if (!r) throw new NotFoundException('Không tìm thấy yêu cầu.');
    if (!['cho', 'da_xep'].includes(r.status)) return { ok: true };
    const was = r.status;
    await this.prisma.datRide.update({ where: { id }, data: { status: 'huy', ghiChu: `${r.ghiChu ? r.ghiChu + ' · ' : ''}Nhân viên hủy rước${b?.ly_do ? ': ' + String(b.ly_do).slice(0, 200) : ''}`.slice(0, 500) } });
    if (was === 'da_xep') {
      if (r.session?.teacherId) await this.notify.send('giao_vien', r.session.teacherId, 'schedule', 'Hủy đón học viên', `Không đón ${r.student.fullName} buổi DAT ${dmy(dbToDate(r.session.date))} ${r.session.startTime} nữa. Học viên vẫn giữ buổi học.`, `ghep-ruoc-huy-${id}-${Date.now()}`).catch(() => false);
      await this.webhook(id, 'da_huy', 'nhan_vien');
    }
    await this.audit.log(u, 'delete', 'ghep-ruoc-dat', id, `Hủy ${rideCode(id)} của ${r.student.fullName}`).catch(() => undefined);
    return { ok: true };
  }
}

@Controller('n8n/ghep-ruoc')
@Public()
@UseGuards(N8nKeyGuard)
export class GhepRuocDatN8nController {
  constructor(private s: GhepRuocDatService, private api: N8nApiService) {}
  @Get('tim') tim(@Query() q: any) { return this.s.tim(q); }
  @Post('cho') async cho(@Body() b: any, @Res({ passthrough: true }) res: any) { const r = await this.api.once(b?.request_id, 'ghep-ruoc-cho', () => this.s.cho(b), 200); res.status(r.status); return r.body; }
  @Post('chon') async chon(@Body() b: any, @Res({ passthrough: true }) res: any) { const r = await this.api.once(b?.request_id, 'ghep-ruoc-chon', () => this.s.chon(b), 200); res.status(r.status); return r.body; }
  @Post('tra-loi') async traLoi(@Body() b: any, @Res({ passthrough: true }) res: any) { const r = await this.api.once(b?.request_id, 'ghep-ruoc-tra-loi', () => this.s.traLoi(b), 200); res.status(r.status); return r.body; }
}

@Controller('ghep-ruoc-dat')
@OfficeOnly()
export class GhepRuocDatController {
  constructor(private s: GhepRuocDatService) {}
  @Get('config') config() { return this.s.config(); }
  @Put('config') saveConfig(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.saveConfig(u, b); }
  @Get('points') points() { return this.s.points(true); }
  @Post('points') addPoint(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.savePoint(u, 0, b); }
  @Put('points/:id') savePoint(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.savePoint(u, id, b); }
  @Get('student/:id') student(@Param('id', ParseIntPipe) id: number) { return this.s.studentPanel(id); }
  @Get('rides') list(@Query('tab') tab: string) { return this.s.list(String(tab ?? 'cho')); }
  @Get('rides/:id/suggest') suggest(@Param('id', ParseIntPipe) id: number, @Query('linh_hoat') lh: string) { return this.s.suggest(id, lh === '1'); }
  @Post('rides/:id/assign') assign(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.staffAssign(u, id, b); }
  @Post('rides/:id/cancel') cancel(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.staffCancel(u, id, b); }
}
