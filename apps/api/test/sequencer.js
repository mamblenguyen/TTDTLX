// Thứ tự chạy e2e cố định: bootstrap (làm rỗng bảng nhân viên) trước, api (dựng dữ liệu mẫu đầy đủ) sau cùng,
// để database _test luôn kết thúc ở trạng thái có đủ dữ liệu cho các kịch bản giao diện.
const Sequencer = require('@jest/test-sequencer').default;
class Fixed extends Sequencer {
  sort(tests) { const rank = (t) => (t.path.includes('bootstrap') ? 0 : 1); return [...tests].sort((a, b) => rank(a) - rank(b) || a.path.localeCompare(b.path)); }
}
module.exports = Fixed;
