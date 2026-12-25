import { GHEP_RUOC_DEFAULT, kipGio, normalizeGhepRuoc, parseLatLng, parseRideCode, parseTripCode, pickupTimeFor, rideCode, roadKm, travelMinutes, tripCode } from './ghep-ruoc';

const cfg = { ...GHEP_RUOC_DEFAULT, trungTamLat: 10.03, trungTamLng: 105.78 };

describe('ghép rước DAT: hàm thuần', () => {
  it('chuẩn hóa cấu hình: mặc định TẮT, giá trị sai về mặc định, tọa độ trung tâm phải đủ cặp', () => {
    expect(normalizeGhepRuoc(null)).toEqual(GHEP_RUOC_DEFAULT);
    expect(normalizeGhepRuoc({ bat: 'on', banKinhKm: '15,5', phutDuPhong: -3, tocDo: 'x', trungTamLat: 10, trungTamLng: '' })).toMatchObject({ bat: true, banKinhKm: 15.5, phutDuPhong: 10, tocDo: 30, trungTamLat: null, trungTamLng: null });
    expect(normalizeGhepRuoc({ trungTamLat: '10.03', trungTamLng: '105.78' })).toMatchObject({ trungTamLat: 10.03, trungTamLng: 105.78 });
  });
  it('đọc tọa độ từ số và link Google Maps', () => {
    expect(parseLatLng('10.0452, 105.7469')).toEqual({ lat: 10.0452, lng: 105.7469 });
    expect(parseLatLng('https://www.google.com/maps/place/X/@10.0852,105.7112,17z/data=!3m1')).toEqual({ lat: 10.0852, lng: 105.7112 });
    expect(parseLatLng('https://www.google.com/maps/place/X/data=!4m6!3m5!1s0x0:0x0!8m2!3d10.1!4d105.6')).toEqual({ lat: 10.1, lng: 105.6 });
    expect(parseLatLng('https://maps.google.com/?q=9.9,105.5')).toEqual({ lat: 9.9, lng: 105.5 });
    expect(parseLatLng('Ninh Kiều')).toBeNull(); expect(parseLatLng('200, 105')).toBeNull();
  });
  it('quãng đường ước tính và thời gian: quãng dài dùng tốc độ liên tỉnh', () => {
    const km = roadKm({ lat: 10.03, lng: 105.78 }, { lat: 10.085, lng: 105.711 }, cfg);
    expect(km).toBeGreaterThan(10); expect(km).toBeLessThan(13);
    expect(travelMinutes(15, cfg)).toBe(30); expect(travelMinutes(40, cfg)).toBe(60); expect(travelMinutes(0, cfg)).toBe(0);
  });
  it('giờ đón = giờ bắt đầu + thời gian xe từ trung tâm (làm tròn 5 phút); buổi quá ngắn thì không đón', () => {
    expect(pickupTimeFor('13:00', '17:00', { lat: 10.03, lng: 105.78 }, cfg)).toEqual({ gioDon: '13:00', phutXe: 0, kmXe: 0 });
    const p = pickupTimeFor('13:00', '17:00', { lat: 10.085, lng: 105.711 }, cfg)!;
    expect(p.phutXe).toBeGreaterThan(20); expect(p.gioDon >= '13:20' && p.gioDon <= '13:30').toBe(true); expect(Number(p.gioDon.slice(3)) % 5).toBe(0);
    expect(pickupTimeFor('13:00', '13:40', { lat: 10.085, lng: 105.711 }, cfg)).toBeNull();
    expect(pickupTimeFor('13:00', '17:00', { lat: 10.085, lng: 105.711 }, GHEP_RUOC_DEFAULT)!.gioDon).toBe('13:00');   // chưa nhập tọa độ trung tâm
  });
  it('kịp giờ: ngoài bán kính, buổi đã qua, hôm nay không kịp', () => {
    expect(kipGio({ ngay: '2027-01-02', gioDon: '13:30', kmHocVien: 3, nowDate: '2027-01-01', nowMin: 600 }, cfg)).toMatchObject({ kip: true, phutDi: 6 });
    expect(kipGio({ ngay: '2027-01-02', gioDon: '13:30', kmHocVien: 12, nowDate: '2027-01-01', nowMin: 600 }, cfg).kip).toBe(false);
    expect(kipGio({ ngay: '2027-01-01', gioDon: '13:30', kmHocVien: 3, nowDate: '2027-01-02', nowMin: 600 }, cfg).kip).toBe(false);
    expect(kipGio({ ngay: '2027-01-01', gioDon: '13:30', kmHocVien: 3, nowDate: '2027-01-01', nowMin: 13 * 60 + 20 }, cfg)).toMatchObject({ kip: false, lyDo: 'Không kịp tới điểm đón lúc 13:30.' });
    expect(kipGio({ ngay: '2027-01-01', gioDon: '13:30', kmHocVien: 3, nowDate: '2027-01-01', nowMin: 13 * 60 }, cfg).kip).toBe(true);
  });
  it('mã ghép và mã chuyến', () => {
    expect(rideCode(123)).toBe('GR-000123'); expect(parseRideCode('GR-000123')).toBe(123); expect(parseRideCode('x')).toBe(0);
    expect(tripCode(55, 'DD07')).toBe('gr-55-dd07'); expect(parseTripCode('gr-55-dd07')).toEqual({ sessionId: 55, pointCode: 'DD07' }); expect(parseTripCode('dat-1')).toBeNull();
  });
});
