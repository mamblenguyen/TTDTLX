import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitParticipants } from '../lib/participants.ts';

const all = [{ id: 1, name: 'Trương Minh Tiến' }, { id: 2, name: 'Nguyễn Tấn Thành' }, { id: 3, name: 'Lê Thị Ngọc Dung' }, { id: 4, name: 'Ngũ Tiến Đạt' }];

test('chỉ người đang trong buổi nằm ở danh sách chính, đúng thứ tự đã chọn', () => {
  const r = splitParticipants(all, all, ['2', '1'], '');
  assert.deepEqual(r.selected.map((s) => s.id), [2, 1]);
  assert.deepEqual(r.others.map((s) => s.id), [3, 4]);
});

test('ô tìm chỉ lọc danh sách có thể thêm, không ẩn người đang trong buổi', () => {
  const r = splitParticipants(all, all, ['1'], 'tiến');
  assert.deepEqual(r.selected.map((s) => s.id), [1]);
  assert.deepEqual(r.others.map((s) => s.id), [4]);
});

test('người đang trong buổi nhưng không còn trong danh sách đang học vẫn hiện để bỏ ra', () => {
  const r = splitParticipants(all, all, ['99', '3'], '');
  assert.deepEqual(r.selected.map((s) => [s.id, 'missing' in s]), [[99, true], [3, false]]);
  assert.equal(r.selected[0].name, 'Học viên #99');
});

test('buổi chưa có ai: danh sách chính trống, mọi học viên ở phần thêm', () => {
  const r = splitParticipants(all, all.slice(0, 2), [], '');
  assert.equal(r.selected.length, 0);
  assert.deepEqual(r.others.map((s) => s.id), [1, 2]);
});
