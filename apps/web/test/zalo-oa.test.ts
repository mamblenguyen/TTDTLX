import test from 'node:test';
import assert from 'node:assert/strict';
import { dangKyXongHet, zaloOaCau } from '../lib/zalo-oa.ts';

const z = (o: object) => ({ trang_thai: 'quan_tam', zalo_id: '1', quan_tam_luc: null, bo_quan_tam_luc: null, quan_tam_cap_nhat: null, ...o }) as any;
test('câu trạng thái Zalo OA', () => {
  const a = '2026-12-30T03:52:00.000Z', b = '2026-12-30T05:00:00.000Z';
  assert.equal(zaloOaCau(z({ quan_tam_luc: a })), 'Đã quan tâm (từ 30/12/2026 10:52)');
  assert.equal(zaloOaCau(z({ quan_tam_luc: a, bo_quan_tam_luc: b })), 'Đã quan tâm (từ 30/12/2026 10:52, từng bỏ quan tâm 30/12/2026 12:00)');
  assert.equal(zaloOaCau(z({ trang_thai: 'bo', quan_tam_luc: a, bo_quan_tam_luc: b })), 'Đã bỏ quan tâm (từ 30/12/2026 12:00)');
  assert.equal(zaloOaCau(z({})), 'Đã quan tâm (chưa rõ ngày)');
  assert.equal(zaloOaCau(null), 'Chưa quan tâm / chưa gắn Zalo');
});

test('chỉ tự về Zalo khi mọi buổi đều đăng ký được', () => {
  assert.equal(dangKyXongHet([{ ok: true }, { ok: true }]), true);
  assert.equal(dangKyXongHet([{ ok: true }, { ok: false }]), false);
  assert.equal(dangKyXongHet([]), false); assert.equal(dangKyXongHet(null), false);
});
