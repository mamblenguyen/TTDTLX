import { GiaiIn, THU_TU_TIN, giaiThichTin } from './giai-thich-tin';
import { JobHistory, N8N_RULES, STUDENT_JOB_KINDS, StudentFacts, pickStudentJob } from './n8n-jobs';
import { loiMocNhac, loiOSo } from './moc-nhac';
import { tamDungCua } from './tam-dung-tin';
import { duocChinhTin } from './dieu-kien-tin';
import { practiceConfigErrors } from './practice';
import { scheduleErrors } from './notify-schedule';
import { addDays } from './time';

const HOM_NAY = '2027-01-15';
/** Số giả ngẫu nhiên cố định để lần chạy nào cũng như nhau. */
const rng = (seed: number) => () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

describe('giải thích tin khớp với bộ chọn tin', () => {
  it('danh sách ưu tiên đủ mọi loại', () => { expect([...THU_TU_TIN].sort()).toEqual([...STUDENT_JOB_KINDS].sort()); });
  it('3000 hồ sơ ngẫu nhiên: tin được chọn luôn là tin ĐỦ ĐIỀU KIỆN đầu tiên theo thứ tự ưu tiên, không có thì không tin nào được báo là đủ', () => {
    const r = rng(7), b = () => r() < 0.5, hay = () => r() < 0.85, so = (n: number) => Math.floor(r() * (n + 1)), thay = new Set<string>(); let co = 0;
    for (let i = 0; i < 3000; i++) {
      const link = { moi_san_tho: { open: hay(), cau: '' }, moi_dat: { open: hay(), cau: '' } };
      const gate = () => (b() ? null : hay() ? { ok: true } : { ok: false, vi: 'cho_thu' as const, ngayMoi: [5] }), tuan = { moi_san_tho: gate(), moi_dat: gate() };
      const mo = (k: 'moi_san_tho' | 'moi_dat') => link[k].open && (tuan[k]?.ok ?? true), n = () => ({ daHoc: so(3), daXep: so(3), can: 6 });
      const hasTheory = b(), sanThoDone = r() < 0.2, start = hasTheory ? addDays(HOM_NAY, -so(60)) : null;
      const f: StudentFacts = { paidFirst: b(), theoryEligible: hay(), hasTheory, hasChoice: r() < 0.2, theoryStart: start, theoryLast: start ? addDays(start, 35) : null, sanTho: sanThoDone ? null : { open: mo('moi_san_tho'), ...n() }, sanThoDone, sanThoDoneDate: null, treoGioDone: r() < 0.1 ? null : b(), treoGioReported: r() < 0.2, sanThoRegistered: true,
        sanThoTu: start ? addDays(start, 36) : null, dat: { open: mo('moi_dat') }, boSung: r() < 0.15 ? ['CCCD'] : [], khamHan: r() < 0.15 ? HOM_NAY : null, tkChuaCo: r() < 0.1,
        moiTuan: { moi_san_tho: !!tuan.moi_san_tho, moi_dat: !!tuan.moi_dat } };
      const hoac = r() < 0.15 ? { cau: b() ? '' : 'Hệ thống mời lại sau.' } : null; if (hoac) { f.hoacDat = { ma: '4-1', moi: !hoac.cau, lan: 1 }; f.sanTho = null; f.dat = null; }
      const hist: JobHistory = {}; for (const k of STUDENT_JOB_KINDS) if (r() < 0.3) hist[k] = { count: 1 + so(5), lastOk: addDays(HOM_NAY, -so(8)) };
      const boQua = STUDENT_JOB_KINDS.filter(() => r() < 0.05), tat = new Set<string>(STUDENT_JOB_KINDS.filter((k) => r() < 0.1 && !(hoac && k === 'moi_san_tho_hoac_dat'))), pre = r() < 0.15, hocPhi = f.paidFirst || b(), datTu = r() < 0.1 ? '2027-02-01' : '';
      const x: GiaiIn = { preStudy: pre, facts: f, hist, tuan, link, boQua: [...boQua], hocPhi, ltKhoa: '', datTu, hoacDat: hoac, hoacDatBat: !tat.has('moi_san_tho_hoac_dat') };
      const job = pickStudentJob(f, HOM_NAY, hist, N8N_RULES, (k) => !tat.has(k as any) && !boQua.includes(k as any) && (!pre || k === 'moi_ly_thuyet') && !(k === 'moi_dat' && !!datTu));
      const g = THU_TU_TIN.map((k) => ({ k, ...giaiThichTin(k, x, HOM_NAY, N8N_RULES, !tat.has(k)) })), dau = g.find((y) => y.tt === 'du');
      expect(dau?.k ?? null).toBe(job?.loai ?? null);
      for (const y of g) expect(y.ly_do.length).toBeGreaterThan(5);
      if (job) { co++; thay.add(job.loai); }
    }
    expect(co).toBeGreaterThan(500); expect(thay.size).toBe(STUDENT_JOB_KINDS.length);   // mẫu thử chạm đủ mọi loại tin
  });
});

describe('ô nhập', () => {
  it('sai thì có câu báo, đúng thì rỗng', () => {
    expect(loiOSo(3, 1, 60)).toBe(''); expect(loiOSo('3', 1, 60)).toBe('');
    for (const v of ['', ' ', null, 'ba', '3,5', '1.5', 0, 61, -1]) expect(loiOSo(v, 1, 60)).not.toBe('');
    expect(loiMocNhac({ remindEveryDays: 3, xacNhanLich: { chaoGiuNgay: 3 } })).toEqual({});
    expect(Object.keys(loiMocNhac({ remindEveryDays: '', xacNhanLich: { chaoGiuNgay: 99 }, tuHuyDoi: { soLanHuy: 'x' }, chiGuiTuNgay: '2026-13-01' })).sort()).toEqual(['chiGuiTuNgay', 'remindEveryDays', 'tuHuyDoi.soLanHuy', 'xacNhanLich.chaoGiuNgay']);
    expect(loiMocNhac({})).toEqual({}); expect(loiMocNhac({ chiGuiTuNgay: '' })).toEqual({});
  });
  it('cấu hình xếp lịch và lịch gửi thông báo', () => {
    expect(practiceConfigErrors({ sanThoMax: 3, tuanDat: { bat: true, soBuoi: 1, ngayMoi: [5] } })).toEqual([]);
    expect(practiceConfigErrors({ sanThoMax: 30, tuanDat: { bat: true, soBuoi: 9, ngayMoi: [] } })).toHaveLength(3);
    expect(scheduleErrors({ debt: { weekday: 1 }, progressAlert: { lapLaiDays: 7 } })).toEqual([]); expect(scheduleErrors({ debt: { weekday: 9 }, progressAlert: { lapLaiDays: 'x' } })).toHaveLength(2);
  });
});

describe('tạm dừng và quyền', () => {
  it('dừng đến HẾT ngày đã chọn', () => {
    expect(tamDungCua({ tamDungTin: { den: HOM_NAY } }, HOM_NAY)).toBeTruthy(); expect(tamDungCua({ tamDungTin: { den: HOM_NAY } }, addDays(HOM_NAY, 1))).toBeNull();
    expect(tamDungCua({ tamDungTin: { den: '' } }, '2030-01-01')).toBeTruthy(); expect(tamDungCua({}, HOM_NAY)).toBeNull(); expect(tamDungCua(null, HOM_NAY)).toBeNull();
  });
  it('ai được chỉnh điều kiện', () => {
    const u = (role: string, p: string[] | null, sup = false) => ({ accountId: 1, role, entityId: 1, name: '', username: '', superAdmin: sup, modulePermissions: p }) as any;
    expect(duocChinhTin(u('admin', null))).toBe(true); expect(duocChinhTin(u('admin', [], true))).toBe(true); expect(duocChinhTin(u('admin', ['cai-dat']))).toBe(false); expect(duocChinhTin(u('admin', ['chinh-dieu-kien-tin']))).toBe(true);
    expect(duocChinhTin(u('sap_lich', null))).toBe(false); expect(duocChinhTin(u('sap_lich', ['chinh-dieu-kien-tin']))).toBe(true); expect(duocChinhTin(u('giao_vien', ['chinh-dieu-kien-tin']))).toBe(false);
  });
});
