/* Hàng đợi gửi khi mất mạng (dùng cho điểm danh ngoài sân tập).
 * Bảo mật: dữ liệu chờ gửi được mã hóa AES-GCM bằng khóa không xuất được (non-extractable) lưu trong IndexedDB của trình duyệt,
 * tự hết hạn sau 48 giờ, và bị xóa khi bấm Đăng xuất. Chỉ lưu nội dung biểu mẫu điểm danh vừa nhập, không lưu trang hay dữ liệu học viên khác. */
(function () {
  'use strict';
  if (!window.indexedDB || !window.crypto || !window.crypto.subtle) return;
  var DB = 'dtlx-offline', TTL = 48 * 3600e3, flushing = false, banner = null;

  function open() {
    return new Promise(function (res, rej) {
      var r = indexedDB.open(DB, 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('kv'); r.result.createObjectStore('q', { autoIncrement: true }); };
      r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); };
    });
  }
  function tx(db, store, mode, fn) { return new Promise(function (res, rej) { var t = db.transaction(store, mode), s = t.objectStore(store), out = fn(s); t.oncomplete = function () { res(out && out.result !== undefined ? out.result : undefined); }; t.onerror = function () { rej(t.error); }; }); }
  function getKey(db) {
    return tx(db, 'kv', 'readonly', function (s) { return s.get('k'); }).then(function (k) {
      if (k) return k;
      return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']).then(function (nk) { return tx(db, 'kv', 'readwrite', function (s) { return s.put(nk, 'k'); }).then(function () { return nk; }); });
    });
  }
  function enc(key, obj) { var iv = crypto.getRandomValues(new Uint8Array(12)); return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, new TextEncoder().encode(JSON.stringify(obj))).then(function (b) { return { iv: iv, data: b, at: Date.now() }; }); }
  function dec(key, rec) { return crypto.subtle.decrypt({ name: 'AES-GCM', iv: rec.iv }, key, rec.data).then(function (b) { return JSON.parse(new TextDecoder().decode(b)); }); }
  function all(db) { return new Promise(function (res, rej) { var out = [], t = db.transaction('q', 'readonly'), c = t.objectStore('q').openCursor(); c.onsuccess = function () { var cur = c.result; if (cur) { out.push({ id: cur.key, rec: cur.value }); cur.continue(); } else res(out); }; c.onerror = function () { rej(c.error); }; }); }
  function del(db, id) { return tx(db, 'q', 'readwrite', function (s) { return s.delete(id); }); }

  function say(text, action) {
    if (!text) { if (banner && banner.parentNode) banner.parentNode.removeChild(banner); banner = null; return; }
    if (!banner) { banner = document.createElement('div'); banner.setAttribute('role', 'status'); banner.style.cssText = 'position:fixed;left:12px;right:12px;top:12px;z-index:99998;max-width:520px;margin:0 auto;background:#fff8e1;color:#5b3b00;border:1px solid #f5d77a;border-radius:12px;padding:10px 14px;font-weight:600;box-shadow:0 8px 24px rgba(0,0,0,.18);display:flex;gap:10px;align-items:center'; document.body.appendChild(banner); }
    banner.textContent = ''; var t = document.createElement('span'); t.style.flex = '1'; t.textContent = text; banner.appendChild(t);
    if (action) { var b = document.createElement('button'); b.type = 'button'; b.textContent = action.label; b.style.cssText = 'background:#0d2b6b;color:#fff;border:0;border-radius:8px;padding:8px 12px;font:inherit;cursor:pointer'; b.addEventListener('click', action.run); banner.appendChild(b); }
  }

  function pending() { return open().then(function (db) { return all(db).then(function (l) { return l.filter(function (x) { return Date.now() - x.rec.at < TTL; }).length; }); }); }
  function refresh() { return pending().then(function (n) { if (n) say('Có ' + n + ' bản điểm danh đang chờ gửi (đã lưu tạm, được mã hóa trên máy này).', { label: 'Gửi ngay', run: flush }); else say(''); return n; }); }

  function enqueue(url, fd) {
    var fields = []; fd.forEach(function (v, k) { if (typeof v === 'string') fields.push([k, v]); });
    return open().then(function (db) { return getKey(db).then(function (key) { return enc(key, { url: url, fields: fields }).then(function (rec) { return tx(db, 'q', 'readwrite', function (s) { return s.add(rec); }); }); }); }).then(refresh);
  }

  function flush() {
    if (flushing || !navigator.onLine) return Promise.resolve();
    flushing = true;
    return open().then(function (db) {
      return Promise.all([getKey(db), all(db)]).then(function (a) {
        var key = a[0], list = a[1], chain = Promise.resolve(), sent = 0, failed = [];
        list.forEach(function (item) {
          chain = chain.then(function () {
            if (Date.now() - item.rec.at >= TTL) return del(db, item.id);
            return dec(key, item.rec).then(function (job) {
              var fd = new FormData(); job.fields.forEach(function (f) { fd.append(f[0], f[1]); });
              return fetch(job.url, { method: 'POST', body: fd, credentials: 'same-origin', redirect: 'follow' }).then(function (r) {
                var bad = /[?&]type=error/.test(r.url) || r.status >= 500 || /dang-nhap/.test(r.url);
                if (bad) { failed.push(decodeURIComponent((r.url.match(/[?&]msg=([^&]*)/) || [, ''])[1].replace(/\+/g, ' ')) || 'Không gửi được.'); return del(db, item.id); }
                sent++; return del(db, item.id);
              });
            }).catch(function (e) { if (e && e.name === 'TypeError') throw e; return del(db, item.id); });
          });
        });
        return chain.then(function () {
          flushing = false;
          if (failed.length) say('Có bản điểm danh không gửi được: ' + failed[0] + ' Hãy mở lại buổi học và điểm danh lại.', { label: 'Đóng', run: function () { say(''); } });
          else if (sent) { say('Đã gửi ' + sent + ' bản điểm danh lưu tạm.', { label: 'Đóng', run: function () { say(''); } }); setTimeout(function () { say(''); }, 6000); }
          else return refresh();
        }, function () { flushing = false; return refresh(); });
      });
    }).catch(function () { flushing = false; });
  }

  function clearAll() { return open().then(function (db) { return tx(db, 'q', 'readwrite', function (s) { return s.clear(); }); }).catch(function () { /* bỏ qua */ }); }

  window.dtlxOffline = { enqueue: enqueue, flush: flush, pending: pending, clear: clearAll };
  window.addEventListener('online', flush);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) flush(); });
  document.addEventListener('click', function (e) { var a = e.target.closest && e.target.closest('a[href*="dang-xuat"]'); if (a) clearAll(); });
  if (/dang-nhap/.test(location.pathname)) { clearAll(); return; }   // màn hình đăng nhập: không giữ dữ liệu của phiên trước
  window.addEventListener('load', function () { refresh().then(function (n) { if (n && navigator.onLine) flush(); }); });
  setInterval(function () { pending().then(function (n) { if (n && navigator.onLine) flush(); }); }, 60000);
})();
