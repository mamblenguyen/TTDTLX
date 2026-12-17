import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freeHangText } from '../lib/hang-text.ts';

const L = ['A1', 'A', 'B1', 'B', 'C1', 'C', 'CE'];

test('chữ tự do được giữ nguyên để không bị xoá khi lưu hồ sơ', () => {
  for (const s of ['Giáo viên lý thuyết. Dạy tại Cần Thơ', 'Toàn thời gian tại Cần Thơ', 'B, C1 (chỉ cuối tuần)', 'B/C1', 'Lý thuyết'])
    assert.equal(freeHangText(s, L), s);
});

test('danh sách mã hạng, "Tất cả hạng" và ô trống vẫn dùng ô tick như cũ', () => {
  for (const s of ['B', 'B, C1', 'b;c1', 'B C1  CE', 'Tất cả hạng', 'Tất cả', 'Toàn bộ', 'all', '', '  ', null, undefined])
    assert.equal(freeHangText(s, L), '');
});
