/* PWA: đăng ký service worker (chỉ lưu tệp tĩnh công khai), nút "Cài ứng dụng" và bật/tắt thông báo đẩy (Web Push). */
(function () {
  'use strict';
  var standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
  var onLogin = /dang-nhap/.test(location.pathname);
  var secure = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  function get(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function set(k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* bỏ qua */ } }

  var swReg = null;
  if (!('serviceWorker' in navigator) || !secure) window.addEventListener('load', function () { if (!onLogin) pushUnsupported(); });
  if ('serviceWorker' in navigator && secure) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/admin/sw.js', { scope: '/admin/' }).then(function (r) { swReg = r; return navigator.serviceWorker.ready; }).then(function (r) { swReg = r; if (!onLogin) pushInit(); }).catch(function () { if (!onLogin) pushUnsupported(); });
    });
    // Đăng xuất: xóa mọi đệm của trình duyệt (thiết bị vẫn giữ đăng ký thông báo; máy chủ chỉ gửi cho người đang có đăng ký)
    document.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a[href*="dang-xuat"]');
      if (a && navigator.serviceWorker.controller) navigator.serviceWorker.controller.postMessage('clear-caches');
    });
  }

  /* ---------- Thanh nhắc nổi (cài ứng dụng / bật thông báo) ---------- */
  var bars = {};
  function hideBar(id) { var b = bars[id]; if (b && b.parentNode) b.parentNode.removeChild(b); delete bars[id]; }
  function showBar(id, text, label, action, dismissKey, offset) {
    if (bars[id]) return;
    var bar = document.createElement('div'); bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', text);
    var tb = document.querySelector('.dtlx-tabbar'), tbh = tb && tb.offsetHeight ? tb.offsetHeight : 0;
    bar.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(' + (12 + (offset || 0) + tbh) + 'px + env(safe-area-inset-bottom,0px));z-index:99999;max-width:420px;margin:0 auto;background:#0d2b6b;color:#fff;border-radius:12px;padding:10px 12px;display:flex;gap:10px;align-items:center;box-shadow:0 8px 24px rgba(0,0,0,.25);font-weight:600;font-size:14px;line-height:1.4';
    var t = document.createElement('span'); t.style.flex = '1'; t.textContent = text; bar.appendChild(t);
    if (action) { var b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.style.cssText = 'background:#ffc72c;color:#0d2b6b;border:0;border-radius:8px;padding:9px 14px;font:inherit;cursor:pointer;min-height:40px'; b.addEventListener('click', action); bar.appendChild(b); }
    var x = document.createElement('button'); x.type = 'button'; x.setAttribute('aria-label', 'Đóng'); x.textContent = '×'; x.style.cssText = 'background:transparent;color:#fff;border:0;font-size:24px;line-height:1;cursor:pointer;padding:0 6px;min-height:40px';
    x.addEventListener('click', function () { if (dismissKey) set(dismissKey, '1'); hideBar(id); }); bar.appendChild(x); document.body.appendChild(bar); bars[id] = bar;
  }

  /* ---------- Cài ứng dụng ---------- */
  var deferred = null;
  if (!standalone && get('dtlx-pwa-dismissed') !== '1') {
    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault(); deferred = e;
      showBar('install', 'Cài ứng dụng lên màn hình chính để mở nhanh như một app.', 'Cài đặt', function () { if (!deferred) return; deferred.prompt(); deferred.userChoice.then(function () { deferred = null; hideBar('install'); }); }, 'dtlx-pwa-dismissed');
    });
    window.addEventListener('appinstalled', function () { set('dtlx-pwa-dismissed', '1'); hideBar('install'); });
    var ua = navigator.userAgent || '';
    if (/iPhone|iPad|iPod/.test(ua) && /Safari/.test(ua) && !/CriOS|FxiOS/.test(ua)) setTimeout(function () { showBar('ios', 'Cài lên iPhone: bấm nút Chia sẻ rồi chọn “Thêm vào MH chính” (cần để nhận thông báo).', '', null, 'dtlx-pwa-dismissed'); }, 2500);
  }

  /* ---------- Thông báo đẩy ---------- */
  function b64(s) { var p = '='.repeat((4 - s.length % 4) % 4), raw = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')), out = new Uint8Array(raw.length); for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i); return out; }
  function api(path, body) {
    var o = { credentials: 'same-origin', headers: { 'content-type': 'application/json' } };
    if (body !== undefined) { o.method = 'POST'; o.body = JSON.stringify(body); }
    return fetch('/api/push/' + path, o).then(function (r) { if (!r.ok) return r.json().catch(function () { return {}; }).then(function (j) { throw new Error(j.message || 'Lỗi ' + r.status); }); return r.json(); });
  }
  var btn = null;
  function paint(sub) {
    if (!btn) return;
    var denied = window.Notification && Notification.permission === 'denied';
    btn.textContent = denied ? '🔕 Thông báo đang bị chặn (mở khóa trong cài đặt trình duyệt)' : sub ? '🔔 Đang bật — bấm để tắt thông báo' : '🔔 Bật thông báo lịch học';
    btn.disabled = !!denied; btn.setAttribute('aria-pressed', sub ? 'true' : 'false');
  }
  function enable() {
    return Notification.requestPermission().then(function (p) {
      if (p !== 'granted') { paint(null); return null; }
      return api('key').then(function (k) { return swReg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(k.key) }); })
        .then(function (sub) { return api('subscribe', { subscription: sub.toJSON() }).then(function () { return sub; }); });
    });
  }
  function disable() {
    return swReg.pushManager.getSubscription().then(function (sub) {
      if (!sub) return null; var ep = sub.endpoint;
      return api('unsubscribe', { endpoint: ep }).catch(function () { /* vẫn hủy phía trình duyệt */ }).then(function () { return sub.unsubscribe(); });
    });
  }
  function pushUnsupported() {
    var host = document.querySelector('[data-dtlx-push-host]'); if (!host || host.firstChild) return;
    var p = document.createElement('p'); p.className = 'dtlx-push-note';
    p.textContent = 'Thiết bị hoặc trình duyệt này chưa hỗ trợ thông báo đẩy. Cần mở bằng địa chỉ HTTPS; trên iPhone cần cài ứng dụng lên màn hình chính (Chia sẻ → Thêm vào MH chính).';
    host.appendChild(p);
  }
  function pushInit() {
    if (!swReg || !('PushManager' in window) || !('Notification' in window) || !swReg.pushManager) { pushUnsupported(); return; }
    var host = document.querySelector('[data-dtlx-push-host]');
    btn = document.createElement('button'); btn.type = 'button'; btn.className = 'dtlx-qldt-btn dtlx-push-btn ' + window.DTLX_BTN.base;
    if (host) host.appendChild(btn);   // không có chỗ trong trang: nút chỉ dùng làm bộ điều khiển ẩn (lời nhắc, tự đăng ký lại)
    swReg.pushManager.getSubscription().then(function (sub) {
      paint(sub);
      // Đăng xuất: hủy đăng ký của thiết bị để người dùng sau không nhận nhầm thông báo của người trước
      document.addEventListener('click', function (e) {
        var a = e.target.closest && e.target.closest('a[href*="dang-xuat"]'); if (!a || !sub) return;
        e.preventDefault(); var go = function () { location.href = a.href; }; var t = setTimeout(go, 2500);
        disable().then(function () { clearTimeout(t); go(); }, go);
      }, true);
      // Đã cấp quyền từ trước (đăng nhập lại / người khác dùng chung máy): tự đăng ký lại cho tài khoản hiện tại
      if (!sub && Notification.permission === 'granted' && get('dtlx-push-off') !== '1') enable().then(function (s) { sub = s; paint(sub); }, function () { /* bỏ qua */ });
      btn.addEventListener('click', function () {
        btn.disabled = true;
        var turningOff = !!sub; set('dtlx-push-off', turningOff ? '1' : '0');
        (sub ? disable().then(function () { return null; }) : enable()).then(function (s) { sub = s; btn.disabled = false; paint(sub); if (s) api('test', {}).catch(function () { /* bỏ qua */ }); }, function (e) { btn.disabled = false; paint(sub); window.dtlxDialog.alert('Không bật được thông báo: ' + (e && e.message ? e.message : 'thử lại sau')); });
      });
      // Nhắc nhẹ một lần: chưa quyết định và chưa từng đóng lời nhắc
      if (!sub && Notification.permission === 'default' && get('dtlx-push-dismissed') !== '1' && (standalone || !/iPhone|iPad|iPod/.test(navigator.userAgent || ''))) {
        setTimeout(function () { showBar('push', 'Bật thông báo để nhận nhắc lịch học và tin quan trọng.', 'Bật', function () { hideBar('push'); btn.click(); }, 'dtlx-push-dismissed', bars.install ? 70 : 0); }, 4000);
      }
    });
  }
})();
