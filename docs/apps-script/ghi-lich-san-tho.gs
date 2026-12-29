/**
 * Ghi lịch sân thô vào Google Sheet LLV (chạy bằng tài khoản chủ sheet, không cần Google Cloud).
 * Cách dùng: mở Sheet → Tiện ích → Apps Script → xóa mã mẫu → dán toàn bộ đoạn này → đổi SECRET bên dưới → Lưu
 * → Triển khai → Triển khai mới → loại "Ứng dụng web" → Thực thi bằng: Tôi → Ai có quyền truy cập: Bất kỳ ai → Triển khai.
 * Sao chép "Địa chỉ ứng dụng web" (…/exec) và dán cùng SECRET vào hệ thống (Cài đặt → Cấu hình sân thô → Đồng bộ sang Google Sheet).
 * Sau khi SỬA mã này phải Triển khai → Quản lý bản triển khai → Chỉnh sửa → Phiên bản mới, nếu không bản cũ vẫn chạy.
 */
var SECRET = 'DAN_MA_BI_MAT_VAO_DAY';   // chuỗi ngẫu nhiên 16–200 ký tự, giống hệt mã dán trong hệ thống
var MAX_ROWS = 1200, MAX_COLS = 26;

function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

// Mở địa chỉ ứng dụng web trên trình duyệt: thấy {"ok":true} nghĩa là đã triển khai đúng.
function doGet() { return out_({ ok: true, hint: 'Ứng dụng ghi lịch sân thô đang chạy. Hệ thống gọi bằng POST.' }); }

function doPost(e) {
  try {
    var b = JSON.parse(e.postData.contents);
    if (!SECRET || SECRET === 'DAN_MA_BI_MAT_VAO_DAY' || b.secret !== SECRET) return out_({ error: 'Sai mã bí mật (hoặc chưa đổi SECRET trong mã Apps Script).' });
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    if (b.id && b.id !== ss.getId()) return out_({ error: 'Apps Script này gắn với một Google Sheet khác. Hãy dán mã vào đúng sheet LLV.' });

    if (b.action === 'tabs') {
      return out_({ tabs: ss.getSheets().map(function (s) {
        var merges = s.getDataRange().getMergedRanges().map(function (r) {
          return { r1: r.getRow() - 1, c1: r.getColumn() - 1, r2: r.getRow() - 1 + r.getNumRows(), c2: r.getColumn() - 1 + r.getNumColumns() };
        });
        return { title: s.getName(), merges: merges };
      }) });
    }

    var s = ss.getSheetByName(String(b.tab || ''));
    if (!s) return out_({ error: 'Không có tab "' + b.tab + '" trên sheet.' });

    if (b.action === 'values') {
      var rows = Math.min(MAX_ROWS, s.getMaxRows()), cols = Math.min(MAX_COLS, s.getMaxColumns());
      return out_({ values: s.getRange(1, 1, rows, cols).getDisplayValues() });
    }

    if (b.action === 'layout') {   // gộp / tách ô (chỉ số 0, cuối loại trừ)
      var lock2 = LockService.getScriptLock();
      lock2.waitLock(30000);
      try {
        (b.ranges || []).forEach(function (m) {
          if (m.r1 < 0 || m.c1 < 0 || m.r2 <= m.r1 || m.c2 <= m.c1 || m.r2 > s.getMaxRows() || m.c2 > s.getMaxColumns()) throw new Error('Vùng gộp/tách ngoài sheet.');
          var rg = s.getRange(m.r1 + 1, m.c1 + 1, m.r2 - m.r1, m.c2 - m.c1);
          if (b.kind === 'merge') rg.merge(); else rg.breakApart();
        });
        SpreadsheetApp.flush();
      } finally { lock2.releaseLock(); }
      return out_({ ok: true });
    }

    if (b.action === 'notes') {   // đọc ghi chú ô
      return out_({ notes: s.getRange(1, 1, Math.min(MAX_ROWS, s.getMaxRows()), Math.min(MAX_COLS, s.getMaxColumns())).getNotes() });
    }

    if (b.action === 'write-notes') {   // ghi chú ô buổi DAT (chuỗi rỗng = xóa ghi chú)
      var lock3 = LockService.getScriptLock();
      lock3.waitLock(30000);
      try {
        (b.edits || []).forEach(function (x) {
          if (x.row < 0 || x.col < 0 || x.row >= s.getMaxRows() || x.col >= s.getMaxColumns()) throw new Error('Ô ngoài vùng sheet (dòng ' + (x.row + 1) + ', cột ' + (x.col + 1) + ').');
          s.getRange(x.row + 1, x.col + 1).setNote(String(x.note || ''));
        });
        SpreadsheetApp.flush();
      } finally { lock3.releaseLock(); }
      return out_({ ok: true });
    }

    if (b.action === 'write') {
      var lock = LockService.getScriptLock();
      lock.waitLock(30000);
      try {
        (b.edits || []).forEach(function (x) {
          if (x.row < 0 || x.col < 0 || x.row >= s.getMaxRows() || x.col >= s.getMaxColumns()) throw new Error('Ô ngoài vùng sheet (dòng ' + (x.row + 1) + ', cột ' + (x.col + 1) + ').');
          s.getRange(x.row + 1, x.col + 1).setValue(String(x.value));
        });
        SpreadsheetApp.flush();
      } finally { lock.releaseLock(); }
      return out_({ ok: true });
    }
    return out_({ error: 'Lệnh không hợp lệ.' });
  } catch (err) {
    return out_({ error: String(err && err.message || err) });
  }
}
