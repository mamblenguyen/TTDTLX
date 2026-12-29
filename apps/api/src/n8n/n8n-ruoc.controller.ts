/**
 * API n8n cho rước học viên văn phòng tỉnh (đợt 2-3, 27/12/2026):
 * - POST /n8n/ruoc/khong-can  học viên tự đi / tự về, không cần rước cho một buổi;
 * - POST /n8n/ruoc/ve-sau     học viên chọn về hôm sau / tự về khi chặng về không có chuyến trong ngày (trả lời tin hoi_ve_sau);
 * - GET  /n8n/ruoc/ngay-co-xe ngày, khung giờ có xe đi / về cho học viên tỉnh (không lộ học viên khác).
 * Xác nhận / xin đổi cho chuyến XR-… dùng R4 sẵn có: POST /n8n/ghep-ruoc/tra-loi.
 */
import { Body, Controller, Get, Injectable, Post, Query, Res, UseGuards } from '@nestjs/common';
import { Public } from '../auth/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { TestEnvService } from '../common/test-env.service';
import { testAllowsHv } from '../common/test-env';
import { hvIdOf, parseHvId } from '../common/n8n-api';
import { buoiCode } from '../common/n8n-jobs';
import { addDays, dateToDb, dbToDate, isDate, nowVN } from '../common/time';
import { PickupKind } from '../common/pickup';
import { PickupService } from '../sessions/pickup.service';
import { PickupRouteService } from '../sessions/pickup-route.service';
import { parsePickupCode } from '../sessions/pickup-info';
import { validLatLng } from '../common/ghep-ruoc';
import { kickSheetSync } from '../common/sheet-kick';
import { N8nApiService, N8nKeyGuard, err } from './n8n-api.service';

@Injectable()
export class N8nRuocService {
  constructor(private prisma: PrismaService, private testEnv: TestEnvService, private pickup: PickupService, private route: PickupRouteService) {}

  private async studentOf(q: any) {
    const id = parseHvId(String(q?.hv_id ?? '').trim().toLowerCase());
    if (!id) throw err(400, 'du_lieu_sai', 'Cần hv_id hợp lệ.');
    const st = await this.prisma.student.findUnique({ where: { id }, select: { id: true, fullName: true } });
    if (!st || !testAllowsHv(await this.testEnv.get(), hvIdOf(id))) throw err(404, 'khong_thay_hoc_vien', 'Không tìm thấy học viên.');
    return st;
  }
  /** ma_buoi (st-/cu-/thi-…) của học viên → buổi nguồn của yêu cầu rước. */
  private async sourceOf(studentId: number, maBuoi: string): Promise<{ kind: PickupKind; sourceId: number } | null> {
    await this.pickup.refresh();
    const hv = hvIdOf(studentId), rows = await this.prisma.pickupRequest.findMany({ where: { studentId, date: { gte: dateToDb(addDays(nowVN().date, -1)) } }, select: { kind: true, sourceId: true, date: true } });
    for (const r of rows) {
      const ngay = dbToDate(r.date);
      if (r.kind === 'thi') {
        const e = await this.prisma.examSession.findUnique({ where: { id: r.sourceId }, select: { data: true } }), gio = /^\d{2}:\d{2}$/.test(String((e?.data as any)?.gio ?? '')) ? String((e!.data as any).gio) : '00:00';
        if (buoiCode('thi', hv, ngay, gio) === maBuoi) return { kind: 'thi', sourceId: r.sourceId };
        continue;
      }
      const s = await this.prisma.session.findUnique({ where: { id: r.sourceId }, select: { startTime: true } });
      if (s && buoiCode(r.kind === 'cam_ung' ? 'cam_ung' : 'san_tho', hv, ngay, s.startTime) === maBuoi) return { kind: r.kind as PickupKind, sourceId: r.sourceId };
    }
    return null;
  }

  /** Vị trí đón học viên tự nhắn qua Zalo: lưu vào hồ sơ, hiện ở tin báo thầy và ghi chú sheet. Tin cũ hơn tin đang lưu thì bỏ qua. */
  async viTriDon(b: any) {
    const st = await this.studentOf(b), noiDung = String(b?.noi_dung ?? '').replace(/\s+/g, ' ').trim(), co = (v: unknown) => v !== null && v !== undefined && String(v).trim() !== '';
    const coToaDo = co(b?.lat) || co(b?.lng), loc = coToaDo && co(b?.lat) && co(b?.lng) ? validLatLng(b.lat, b.lng) : null;
    if (coToaDo && !loc) throw err(400, 'du_lieu_sai', 'lat, lng phải là tọa độ hợp lệ và gửi đủ cả hai (hoặc để null cả hai).');
    if (!noiDung && !loc) throw err(400, 'du_lieu_sai', 'Cần noi_dung hoặc lat, lng.');
    if (noiDung.length > 500) throw err(400, 'du_lieu_sai', 'noi_dung tối đa 500 ký tự.');
    const luc = co(b?.luc) ? new Date(String(b.luc)) : new Date();
    if (isNaN(luc.getTime())) throw err(400, 'du_lieu_sai', 'luc phải là thời điểm ISO (vd. 2026-12-29T10:00:00+07:00).');
    const cu = await this.prisma.student.findUniqueOrThrow({ where: { id: st.id }, select: { pickupSpotAt: true } });
    if (cu.pickupSpotAt && cu.pickupSpotAt.getTime() > luc.getTime()) return { ok: true, hv_id: hvIdOf(st.id), da_luu: false, ly_do: 'Đã có vị trí đón mới hơn.' };
    await this.prisma.student.update({ where: { id: st.id }, data: { pickupSpot: noiDung || null, pickupLat: loc?.lat ?? null, pickupLng: loc?.lng ?? null, pickupSpotAt: luc } });
    kickSheetSync();
    return { ok: true, hv_id: hvIdOf(st.id), da_luu: true };
  }

  async khongCan(b: any) {
    const st = await this.studentOf(b), maBuoi = String(b?.ma_buoi ?? '').trim(), chieu = ['di', 've', 'ca_hai'].includes(String(b?.chieu)) ? (String(b.chieu) as 'di' | 've' | 'ca_hai') : 'ca_hai';
    if (!maBuoi) throw err(400, 'du_lieu_sai', 'Cần ma_buoi.');
    const src = await this.sourceOf(st.id, maBuoi);
    if (!src) throw err(404, 'khong_tim_thay', 'Buổi này không có yêu cầu rước (không phải buổi sân thô / cảm ứng / thi của học viên tỉnh, hoặc đã qua).');
    const da_go = await this.pickup.optOut(st.id, src.kind, src.sourceId, src.kind === 'thi' && chieu === 've' ? 'di' : chieu);
    return { ok: true, ma_buoi: maBuoi, da_go };
  }

  async veSau(b: any) {
    const st = await this.studentOf(b), lc = String(b?.lua_chon ?? '');
    if (lc !== 've_hom_sau' && lc !== 'tu_ve') throw err(400, 'du_lieu_sai', 'lua_chon chỉ nhận ve_hom_sau hoặc tu_ve.');
    let returnId = 0;
    const code = parsePickupCode(b?.ma_ghep);
    if (code) {   // mã chặng đi (hoặc mã chặng về) trong tin hoi_ve_sau
      const r = await this.prisma.pickupRequest.findUnique({ where: { id: code }, select: { studentId: true, kind: true, sourceId: true, chieu: true } });
      if (!r || r.studentId !== st.id) throw err(404, 'khong_tim_thay', 'Không tìm thấy chuyến rước này.');
      returnId = r.chieu === 've' ? code : (await this.prisma.pickupRequest.findFirst({ where: { studentId: st.id, kind: r.kind, sourceId: r.sourceId, chieu: 've' }, select: { id: true } }))?.id ?? 0;
    } else {
      const maBuoi = String(b?.ma_buoi ?? '').trim();
      if (!maBuoi) throw err(400, 'du_lieu_sai', 'Cần ma_ghep hoặc ma_buoi.');
      const src = await this.sourceOf(st.id, maBuoi);
      if (src) returnId = (await this.prisma.pickupRequest.findFirst({ where: { studentId: st.id, kind: src.kind, sourceId: src.sourceId, chieu: 've' }, select: { id: true } }))?.id ?? 0;
    }
    if (!returnId) throw err(404, 'khong_tim_thay', 'Buổi này không có chặng về (chỉ sân thô và cảm ứng có chặng về).');
    const r = await this.pickup.returnChoice(returnId, lc);
    if (!r.ok) throw err(409, 'khong_doi_duoc', r.ly_do ?? 'Không đổi được.');
    return { ok: true, lua_chon: lc, ngay_ve: r.ngayVe };
  }

  async ngayCoXe(q: any) {
    const st = await this.studentOf(q), loai = String(q?.loai ?? 'san_tho');
    if (loai !== 'san_tho' && loai !== 'cam_ung') throw err(400, 'du_lieu_sai', 'loai chỉ nhận san_tho hoặc cam_ung.');
    const today = nowVN().date, tu = isDate(String(q?.tu ?? '')) ? String(q.tu) : addDays(today, 1), den = isDate(String(q?.den ?? '')) ? String(q.den) : addDays(tu, 6);
    if (den < tu) throw err(400, 'du_lieu_sai', 'den phải sau tu.');
    if (Date.parse(den) - Date.parse(tu) > 13 * 86_400_000) throw err(400, 'du_lieu_sai', 'Tối đa 14 ngày mỗi lần.');
    const r = await this.route.ngayCoXe(st.id, loai, tu, den);
    return { hv_id: hvIdOf(st.id), loai, ...r };
  }
}

@Controller('n8n/ruoc')
@Public()
@UseGuards(N8nKeyGuard)
export class N8nRuocController {
  constructor(private s: N8nRuocService, private api: N8nApiService) {}
  @Post('khong-can') async khongCan(@Body() b: any, @Res({ passthrough: true }) res: any) { const r = await this.api.once(b?.request_id, 'ruoc-khong-can', () => this.s.khongCan(b), 200); res.status(r.status); return r.body; }
  @Post('ve-sau') async veSau(@Body() b: any, @Res({ passthrough: true }) res: any) { const r = await this.api.once(b?.request_id, 'ruoc-ve-sau', () => this.s.veSau(b), 200); res.status(r.status); return r.body; }
  @Get('ngay-co-xe') ngayCoXe(@Query() q: any) { return this.s.ngayCoXe(q); }
}

@Controller('n8n/hoc-vien')
@Public()
@UseGuards(N8nKeyGuard)
export class N8nViTriDonController {
  constructor(private s: N8nRuocService, private api: N8nApiService) {}
  @Post('vi-tri-don') async viTriDon(@Body() b: any, @Res({ passthrough: true }) res: any) { if (!b?.request_id) { res.status(200); return this.s.viTriDon(b); } const r = await this.api.once(b.request_id, 'vi-tri-don', () => this.s.viTriDon(b), 200); res.status(r.status); return r.body; }
}
