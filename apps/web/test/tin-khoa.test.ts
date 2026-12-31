import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cauHoiGui, tomTatTin } from '../lib/tin-khoa.ts';

const d = { dot: 1, tong: 10, da_nhan: 6, can_bao_tay: 1, khong_gui: 1, chua_nhan: 2, dang_gui: 0, gui_ngay: false };
test('tin khai giảng: câu tóm tắt và câu hỏi trước khi gửi nêu đúng số người, giờ gửi', () => {
  assert.equal(tomTatTin(d), '6/10 người đã nhận, 2 chưa nhận, 1 cần báo tay, 1 hệ thống không tự gửi.');
  assert.equal(tomTatTin({ ...d, dot: 0 }), 'Chưa gửi lần nào. Lớp có 10 học viên, trong đó 1 người hệ thống không tự gửi được.');
  assert.equal(tomTatTin({ ...d, tong: 0 }), 'Lớp chưa có học viên.');
  assert.equal(cauHoiGui(d, 'chua_nhan'), 'Gửi tin khai giảng cho 2 học viên? Tin được gửi vào khoảng 8h05 sáng tới.');
  assert.equal(cauHoiGui({ ...d, gui_ngay: true }, 'ca_lop'), 'Gửi lại cho cả lớp (9 người)? 6 người đã nhận sẽ nhận thêm một tin nữa. Tin được gửi ngay.');
});
