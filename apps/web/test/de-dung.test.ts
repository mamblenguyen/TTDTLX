import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chamTien, docTien, soTien } from '../lib/tien.ts';
import { deHieu } from '../lib/chu-de.ts';
import { HUONG_DAN } from '../lib/huong-dan.ts';

test('số tiền: gõ hay dán kiểu nào cũng ra chữ số trần, hiện có dấu chấm', () => {
  for (const v of ['15000000', '15.000.000', '15,000,000 đ', '015000000', '15000000.00']) assert.equal(soTien(v), '15000000');
  assert.equal(soTien(''), ''); assert.equal(soTien(null), ''); assert.equal(soTien('0'), '0'); assert.equal(soTien('1.500'), '1500');
  assert.equal(chamTien('15000000'), '15.000.000'); assert.equal(chamTien('500'), '500'); assert.equal(chamTien(''), '');
});
test('đọc số tiền', () => {
  assert.equal(docTien('15000000'), '15 triệu đồng'); assert.equal(docTien('7500000'), '7 triệu 500 nghìn đồng'); assert.equal(docTien('1250000000'), '1 tỷ 250 triệu đồng'); assert.equal(docTien('0'), '');
});
test('chữ kỹ thuật không còn trên màn hình', () => {
  const cau = ['n8n sẽ tự gửi', 'Học viên không quan tâm OA', 'n8n không gửi được', 'Gửi ZBS tốn phí', 'cần nhập webhook n8n', 'OA chưa gửi được', 'n8n báo lỗi ZBS'];
  for (const c of cau) assert.doesNotMatch(deHieu(c), /n8n|\bOA\b|ZBS|webhook/i);
  assert.equal(deHieu('n8n sẽ tự gửi'), 'Hệ thống sẽ tự gửi'); assert.equal(deHieu('n8n không gửi được'), 'Hệ thống không gửi được');
  assert.equal(deHieu('Lịch học ngày mai'), 'Lịch học ngày mai');
});
test('hướng dẫn: mỗi trang 3–4 bước, không chữ kỹ thuật', () => {
  for (const [k, h] of Object.entries(HUONG_DAN)) { assert.ok(h.buoc.length >= 3 && h.buoc.length <= 4, k); assert.doesNotMatch(JSON.stringify(h), /n8n|ZBS|webhook|\bOA\b/i, k); }
});
