import { BadRequestException, Controller, Get, Injectable, Query } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { OfficeOnly } from '../auth/decorators';
import { HO_SO_MOI_JOB, LOAI_BAT_LABEL, boQuaText } from '../common/n8n-jobs';
import { maskCccdInText } from '../common/tin-text';
import { PROGRESS_ALERT_TITLE } from '../common/progress-alert';
import { nowVN, dateToDb, isDate } from '../common/time';
import { parseHvId } from '../common/n8n-api';
import { N8nApiService } from './n8n-api.service';

type Row = { ten: string; ma_ho_so: string; sdt: string; ghi_chu: string };
const CAP = 200;

/**
 * Tình trạng tin n8n theo ngày (CMS): mỗi loại tin có số việc theo trạng thái và danh sách học viên.
 * da_oa / da_zbs (ZBS tốn phí) / gui_tay (nhóm hoặc nhân viên gửi tay) / bo_qua (n8n bỏ qua) / loi (n8n báo ok: false, kèm lý do) / cho_gui (đang chờ n8n, kể cả chưa nhận được tin).
 * Chỉ đọc; không đổi dữ liệu.
 */
@Injectable()
export class N8nStatusService {
  constructor(private prisma: PrismaService, private api: N8nApiService) {}

  async day(ngayIn: unknown) {
    const ngay = ngayIn === undefined || ngayIn === '' ? nowVN().date : String(ngayIn);
    if (!isDate(ngay)) throw new BadRequestException('ngay phải có dạng YYYY-MM-DD.');
    const from = new Date(dateToDb(ngay).getTime() - 7 * 3600e3), to = new Date(from.getTime() + 86400e3);   // ngày theo giờ Việt Nam
    const rules = await this.api.rules(), tat = (k: string) => rules.loaiBat[k] === false;
    const logs = await this.prisma.n8nJob.findMany({ where: { sentAt: { gte: from, lt: to } }, orderBy: { id: 'asc' }, take: 5000 });
    const [jobs, buoi] = await Promise.all([this.api.pendingJobs(ngay), this.api.buoiHoc(ngay)]);
    const ids = new Set<number>(logs.map((l) => l.studentId).filter((x) => x > 0));
    for (const v of jobs.viec) { const n = v.hv_id ? parseHvId(v.hv_id) : 0; if (n) ids.add(n); }
    for (const b of buoi.buoi) { const n = parseHvId(b.hv_id); if (n) ids.add(n); }
    const st = new Map((ids.size ? await this.prisma.student.findMany({ where: { id: { in: [...ids] } }, select: { id: true, fullName: true, profileCode: true, phone: true } }) : []).map((s) => [s.id, s]));
    const row = (id: number, name: string, note = ''): Row => { const s = st.get(id); return { ten: s?.fullName ?? name, ma_ho_so: s?.profileCode ?? '', sdt: s?.phone ?? '', ghi_chu: note }; };

    const by = new Map<string, { dem: Record<string, number>; ds: Record<string, Row[]> }>();
    const slot = (loai: string) => { let x = by.get(loai); if (!x) { x = { dem: { da_oa: 0, da_zbs: 0, gui_tay: 0, bo_qua: 0, loi: 0, cho_gui: 0 }, ds: { da_oa: [], da_zbs: [], gui_tay: [], bo_qua: [], loi: [], cho_gui: [] } }; by.set(loai, x); } return x; };
    const put = (loai: string, tt: string, r: Row) => { const x = slot(loai); x.dem[tt]++; if (x.ds[tt].length < CAP) x.ds[tt].push(r); };
    // Tin chào đã mời lý thuyết: hệ thống tự ghi thêm "moi_ly_thuyet lần 1" cùng giờ gửi. Đó là MỘT tin nên không đếm hai lần (số tin, tiền ZBS).
    const chao = new Set(logs.filter((l) => l.kind === HO_SO_MOI_JOB && l.ok).map((l) => `${l.studentId}|${l.sentAt.getTime()}`));
    for (const l of logs) {
      if (l.kind === 'moi_ly_thuyet' && l.ok && /:1$/.test(l.jobCode) && chao.has(`${l.studentId}|${l.sentAt.getTime()}`)) continue;
      if (l.channel === 'bo_qua') put(l.kind, 'bo_qua', row(l.studentId, '', boQuaText(l.error)));
      else if (!l.ok) put(l.kind, 'loi', row(l.studentId, '', l.error || 'n8n không ghi lý do'));
      else if (l.channel === 'oa') put(l.kind, 'da_oa', row(l.studentId, ''));
      else if (l.channel === 'zbs') put(l.kind, 'da_zbs', row(l.studentId, ''));
      else put(l.kind, 'gui_tay', row(l.studentId, l.channel === 'nhom' ? 'Gửi nhóm nhân viên' : ''));
    }
    for (const v of jobs.viec) put(v.loai, 'cho_gui', row(v.hv_id ? parseHvId(v.hv_id) : 0, v.ho_ten ?? ''));
    for (const b of buoi.buoi) put('nhac_buoi_hoc', 'cho_gui', row(parseHvId(b.hv_id), b.ho_ten ?? ''));
    for (const k of Object.keys(LOAI_BAT_LABEL)) if (tat(k)) slot(k);
    const loai = [...by.entries()].filter(([k]) => k in LOAI_BAT_LABEL || k === 'hoi_tk_treo_gio').map(([ma, x]) => ({ ma, ten: LOAI_BAT_LABEL[ma] ?? ma, tat: tat(ma), dem: x.dem, ds: x.ds }));
    const zbs = loai.reduce((n, l) => n + l.dem.da_zbs, 0), gia = (ma: string) => rules.giaZbsLoai[ma] ?? rules.giaZbs;
    const tu = await this.prisma.studentSelfAction.groupBy({ by: ['action'], where: { createdAt: { gte: from, lt: to } }, _count: { _all: true } }), nTu = (a: string) => tu.find((x) => x.action === a)?._count._all ?? 0;
    return { ngay, tu_huy_doi: { huy: nTu('huy'), doi: nTu('doi') }, tong_zbs: zbs, don_gia_zbs: rules.giaZbs, tong_tien_zbs: loai.reduce((n, l) => n + l.dem.da_zbs * gia(l.ma), 0), loai };
  }
}

/**
 * Xem trước khi chạy thật: số việc n8n sẽ nhận trong ngày NẾU môi trường thử đã tắt (không gửi gì, không ghi gì). Chỉ hiện số lượng.
 * uoc_tinh_zbs_toi_da: giả sử MỌI việc của loại đặt kênh oa_zbs đều không đi được OA, nên phải trả ZBS.
 */
@Injectable()
export class N8nPreviewService {
  constructor(private api: N8nApiService) {}
  /** `hvIds`: chỉ xem các học viên này (mã hv_id, cách nhau dấu phẩy); trống = tất cả. */
  async day(ngayIn: unknown, hvIds: unknown = '') {
    const rules = await this.api.rules(), j = await this.api.pendingJobs(ngayIn, true), b = await this.api.buoiHoc(j.ngay, true);
    const only = new Set(String(hvIds ?? '').toLowerCase().split(/[\s,;]+/).filter((x) => /^[0-9a-z]{1,10}$/.test(x)));
    if (only.size) { j.viec = j.viec.filter((v: any) => only.has(String(v.hv_id ?? '').toLowerCase())); j.giu = (j.giu ?? []).filter((v: any) => only.has(String(v.hv_id ?? '').toLowerCase())); b.buoi = b.buoi.filter((r: any) => only.has(String(r.hv_id ?? '').toLowerCase())); }
    const by = new Map<string, { so: number; hv: Set<string>; zbs: number; kenh: string }>();
    const add = (loai: string, hv: string, kenh: string, giaKey: string) => {
      const x = by.get(loai) ?? { so: 0, hv: new Set<string>(), zbs: 0, kenh };
      x.so++; if (hv) x.hv.add(hv); if (kenh === 'oa_zbs') x.zbs += rules.giaZbsLoai[giaKey] ?? 0;
      by.set(loai, x);
    };
    for (const v of j.viec) {
      const tin: { tieu_de?: string }[] = Array.isArray(v.du_lieu?.cac_tin) ? v.du_lieu.cac_tin : [];
      add(v.du_lieu?.loai_tin ?? v.loai, v.hv_id, v.kenh_gui ?? '', v.du_lieu?.loai_tin ? v.du_lieu.loai_tin : v.loai === 'thong_bao' ? (tin.length > 0 && tin.every((x) => x.tieu_de === PROGRESS_ALERT_TITLE) ? 'thong_bao_tien_do' : 'thong_bao_khac') : v.loai);
    }
    for (const r of b.buoi) add('nhac_buoi_hoc', r.hv_id, b.kenh_gui ?? '', 'nhac_buoi_hoc');
    const loai = [...by.entries()].map(([ma, x]) => ({ ma, ten: LOAI_BAT_LABEL[ma] ?? ma, so_viec: x.so, so_hoc_vien: x.hv.size, kenh_gui: x.kenh, uoc_tinh_zbs_toi_da: x.zbs })).sort((a, c) => c.so_viec - a.so_viec);
    // Chi tiết từng học viên sẽ nhận tin gì (tối đa 1000 dòng); số CCCD trong du_lieu được che
    const che = (x: unknown) => JSON.parse(maskCccdInText(JSON.stringify(x ?? null)));
    const tenLoai = (k: string) => LOAI_BAT_LABEL[k] ?? k;
    // Việc đang giữ chờ tin chào liệt kê kèm trang_thai riêng, không tính vào các số tổng
    const dong = (v: any, trang_thai: string, ghi_chu: string) => ({ hv_id: v.hv_id ?? '', ho_ten: v.ho_ten ?? '', loai: v.loai, ten_loai: tenLoai(v.loai), kenh_gui: v.kenh_gui ?? '', co_zalo_id: !!v.zalo_id, ma_viec: v.ma_viec, doi_tuong: v.doi_tuong, noi_dung_du_kien: typeof v.du_lieu?.tin_nhan === 'string' ? maskCccdInText(v.du_lieu.tin_nhan) : null, du_lieu: che(v.du_lieu), trang_thai, ghi_chu });
    const chi_tiet = [
      ...j.viec.map((v: any) => dong(v, 'se_gui', '')),
      ...(j.giu ?? []).map((v: any) => dong(v, 'dang_giu_cho_tin_chao', 'đang giữ chờ tin chào')),
      ...b.buoi.map((r: any) => ({ hv_id: r.hv_id ?? '', ho_ten: r.ho_ten ?? '', loai: 'nhac_buoi_hoc', ten_loai: tenLoai('nhac_buoi_hoc'), kenh_gui: b.kenh_gui ?? '', co_zalo_id: !!r.zalo_id, ma_viec: r.ma_buoi ?? '', doi_tuong: 'hoc_vien', noi_dung_du_kien: typeof r.tin_nhan === 'string' ? maskCccdInText(r.tin_nhan) : null, du_lieu: null, trang_thai: 'se_gui', ghi_chu: '' })),
    ].slice(0, 1000);
    return { ngay: j.ngay, che_do_thu_dang_bat: j.che_do_thu, tong_viec: loai.reduce((n, l) => n + l.so_viec, 0), tong_hoc_vien: new Set([...j.viec.map((v: any) => v.hv_id), ...b.buoi.map((r: any) => r.hv_id)].filter(Boolean)).size, uoc_tinh_zbs_toi_da: loai.reduce((n, l) => n + l.uoc_tinh_zbs_toi_da, 0), loai_tat: j.loai_tat, dang_giu: (j.giu ?? []).length, giu_toi_da_ngay: j.giu_ngay ?? null, loai, chi_tiet, loc_theo_hv: only.size ? [...only] : null };
  }
}

@Controller('n8n-tinh-trang')
export class N8nStatusController {
  constructor(private s: N8nStatusService, private p: N8nPreviewService) {}
  @OfficeOnly() @Get() get(@Query('ngay') ngay: string) { return this.s.day(ngay); }
  @OfficeOnly() @Get('xem-truoc') preview(@Query('ngay') ngay: string, @Query('hv_ids') hvIds: string) { return this.p.day(ngay, hvIds); }
}
