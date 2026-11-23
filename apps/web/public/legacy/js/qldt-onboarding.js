/* Hướng dẫn lần đầu theo vai trò: 4–5 bước ngắn, bỏ qua được, xem lại ở mục Trợ giúp. Nhớ theo từng tài khoản trên máy này. */
(function () {
  'use strict';
  var body = document.body, role = body && body.getAttribute('data-role'), uid = body && body.getAttribute('data-uid');
  if (!role) return;
  var TOURS = {
    hoc_vien: [
      ['Chào mừng bạn! 👋', 'Trang này cho bạn biết ngay: hôm nay có học không, học mấy giờ, ở đâu, với giáo viên nào. Phía dưới là lịch cả tháng.'],
      ['Xin đổi giờ học', 'Bấm nút "Xin đổi giờ" (ở khung trên cùng hoặc ở danh sách lịch sắp tới), chọn ngày rồi chọn khung giờ còn trống. Giáo viên và quản lý sẽ duyệt, bạn nhận thông báo khi có kết quả.'],
      ['Xem tiến độ và học phí', 'Mục "Tiến độ học" cho biết bạn đã học bao nhiêu, còn thiếu bao nhiêu. Công nợ và các đợt đóng học phí nằm ngay bên dưới.'],
      ['Nhận nhắc lịch trên điện thoại', 'Vào mục "Cài đặt & Trợ giúp" rồi bấm "🔔 Bật thông báo lịch học". Nên cài ứng dụng lên màn hình chính để mở nhanh như một app.'],
      ['Cần giúp đỡ?', 'Mục "Cài đặt & Trợ giúp" có số điện thoại, Zalo, giờ làm việc của trung tâm và nút chỉnh cỡ chữ A− / A+ cho dễ đọc.'],
    ],
    giao_vien: [
      ['Chào mừng thầy/cô! 👋', 'Đầu trang là "Việc hôm nay": mỗi buổi dạy một thẻ lớn gồm giờ, lớp, số học viên, xe và địa điểm.'],
      ['Điểm danh một chạm', 'Bấm "Điểm danh ngay" sau khi buổi kết thúc. Mặc định mọi người "Có mặt", chỉ chạm "Vắng" cho người vắng; dùng nút + / − chỉnh giờ và km rồi bấm Lưu ở đáy màn hình.'],
      ['Mất mạng ngoài sân tập?', 'Cứ điểm danh bình thường: hệ thống lưu tạm (đã mã hóa) trên máy và tự gửi khi có mạng trở lại. Một thanh báo sẽ hiện số bản đang chờ.'],
      ['Xin nghỉ và lịch dạy', 'Thanh "Lịch dạy · Xin nghỉ · Giờ dạy" ở các trang giúp chuyển nhanh. Khi người sắp lịch xử lý đề nghị của bạn, bạn nhận thông báo.'],
      ['Cần giúp đỡ?', 'Mục "Cài đặt & Trợ giúp" có số điện thoại trung tâm. Bật thông báo ở đó để nhận lịch dạy mới ngay trên điện thoại.'],
    ],
    sap_lich: [
      ['Chào mừng bạn! 👋', 'Trang Tổng quan gom việc của bạn: lịch hôm nay, đề nghị chờ duyệt, lịch vừa thay đổi và cảnh báo sớm.'],
      ['Hàng chờ duyệt', 'Ở mục "Đăng ký lịch học" có bảng "Hàng chờ duyệt" sắp theo thứ tự cũ nhất: lọc theo loại, tick nhiều đề nghị rồi duyệt hoặc từ chối hàng loạt, hoặc bấm "Xem & duyệt" để xem chi tiết.'],
      ['Xếp lịch nhanh', 'Bấm dấu + trên lịch hoặc kéo thả buổi sang ngày/giờ khác. Có thể chọn "Lặp hằng tuần" để xếp nhiều buổi một lần. Nếu trùng, hệ thống gợi ý ngay khung giờ gần nhất và giáo viên đang rảnh.'],
      ['Cảnh báo sớm', 'Cuối trang Tổng quan cho biết xe, giấy phép giáo viên, giấy khám học viên sắp hết hạn và các buổi đã qua chưa điểm danh.'],
      ['Cần giúp đỡ?', 'Mục "Cài đặt & Trợ giúp" có thông tin liên hệ. Bật thông báo ở đó để nhận đề nghị mới ngay trên điện thoại.'],
    ],
    admin: [
      ['Chào mừng bạn! 👋', 'Trang Tổng quan cho số liệu chính của trung tâm. Menu phía trên chia theo nhóm: Đào tạo, Lịch học, Tài chính, Xe &amp; thuê xe, Hệ thống.'],
      ['Thiết lập thông tin liên hệ', 'Vào Hệ thống → Cài đặt thông báo để nhập số điện thoại, Zalo, giờ làm việc (hiện cho mọi người ở mục Trợ giúp) và bật các kênh thông báo: đẩy trên ứng dụng (miễn phí), email, Zalo, SMS.'],
      ['Cần giúp đỡ?', 'Mục "Cài đặt & Trợ giúp" có hướng dẫn cho từng vai trò. Bạn có thể xem lại hướng dẫn này bất cứ lúc nào ở đó.'],
    ],
  };
  var steps = (TOURS[role] || TOURS.admin).map(function (s) { return [s[0], s[1].replace(/&amp;/g, '&')]; });
  var KEY = 'dtlx-onb-' + role + '-' + (uid || '0');
  function seen() { try { return window.localStorage.getItem(KEY) === '1'; } catch (e) { return true; } }
  function mark() { try { window.localStorage.setItem(KEY, '1'); } catch (e) { /* bỏ qua */ } }

  function open() {
    if (document.getElementById('dtlx-onb')) return;
    var i = 0, dlg = document.createElement('dialog'); dlg.id = 'dtlx-onb'; dlg.setAttribute('aria-labelledby', 'dtlx-onb-t');
    dlg.style.cssText = 'border:0;border-radius:16px;padding:0;max-width:440px;width:calc(100% - 32px);box-shadow:0 20px 60px rgba(0,0,0,.35)';
    var wrap = document.createElement('div'); wrap.style.cssText = 'padding:22px 22px 18px;font-size:16px;line-height:1.55;color:#1f2937';
    var dots = document.createElement('div'), h = document.createElement('h2'), p = document.createElement('p'), row = document.createElement('div');
    h.id = 'dtlx-onb-t'; h.style.cssText = 'margin:8px 0 8px;font-size:21px;color:#0d2b6b'; p.style.cssText = 'margin:0 0 18px'; dots.style.cssText = 'display:flex;gap:6px';
    row.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;justify-content:space-between;align-items:center';
    function btn(label, primary) { var b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.style.cssText = 'min-height:46px;padding:0 18px;border-radius:10px;font:inherit;font-weight:700;cursor:pointer;border:1px solid ' + (primary ? '#0d2b6b' : '#cbd5e1') + ';background:' + (primary ? '#0d2b6b' : '#fff') + ';color:' + (primary ? '#fff' : '#0d2b6b'); return b; }
    var skip = btn('Bỏ qua', false), back = btn('← Trước', false), next = btn('Tiếp →', true), grp = document.createElement('div'); grp.style.cssText = 'display:flex;gap:8px';
    grp.appendChild(back); grp.appendChild(next); row.appendChild(skip); row.appendChild(grp);
    wrap.appendChild(dots); wrap.appendChild(h); wrap.appendChild(p); wrap.appendChild(row); dlg.appendChild(wrap); document.body.appendChild(dlg);
    function paint() {
      dots.textContent = ''; steps.forEach(function (_, k) { var d = document.createElement('span'); d.style.cssText = 'height:6px;flex:1;border-radius:6px;background:' + (k <= i ? '#0d2b6b' : '#dbe3f0'); dots.appendChild(d); });
      h.textContent = steps[i][0]; p.textContent = steps[i][1]; back.style.visibility = i ? 'visible' : 'hidden'; next.textContent = i === steps.length - 1 ? 'Bắt đầu dùng' : 'Tiếp →';
    }
    function done() { mark(); dlg.close(); }
    skip.addEventListener('click', done); back.addEventListener('click', function () { if (i > 0) { i--; paint(); } });
    next.addEventListener('click', function () { if (i < steps.length - 1) { i++; paint(); } else done(); });
    dlg.addEventListener('close', function () { mark(); dlg.remove(); }); dlg.addEventListener('cancel', function () { mark(); });
    paint(); dlg.showModal(); next.focus();
  }

  document.addEventListener('click', function (e) { var t = e.target.closest && e.target.closest('[data-dtlx-onboard]'); if (t) { e.preventDefault(); open(); } });
  var onHome = /^\/admin\/?(dashboard)?$/.test(location.pathname);
  if (onHome && !seen()) setTimeout(open, 600);
})();
