/* Giao dien dien thoai: moi bang du lieu hien thanh the (nhan: gia tri), khong can cuon ngang.
   Chi gan nhan cho o; viec bo cuc nam trong CSS (@media <= 768px) nen may tinh khong doi. */
(function () {
    'use strict';
    function labelTables(root) {
        Array.prototype.forEach.call((root || document).querySelectorAll('table.dtlx-qldt-table'), function (t) {
            if (t.dataset.mobileDone) return;
            t.dataset.mobileDone = '1';
            if (t.classList.contains('dtlx-load-grid')) { t.classList.add('dtlx-no-cards'); return; }
            var heads = Array.prototype.map.call(t.querySelectorAll('thead th'), function (th) { return th.textContent.trim(); });
            if (!heads.length) return;
            t.classList.add('dtlx-cards');
            Array.prototype.forEach.call(t.querySelectorAll('tbody tr'), function (tr) {
                var i = 0;
                Array.prototype.forEach.call(tr.children, function (td) {
                    if (td.tagName !== 'TD' && td.tagName !== 'TH') return;
                    var span = td.colSpan || 1;
                    td.setAttribute('data-label', span > 1 ? '' : (heads[i] || ''));
                    if (td.querySelector('input:not([type=hidden]),select,textarea')) td.classList.add('has-input');
                    if (!td.textContent.trim() && !td.querySelector('input,select,textarea,a,button,img')) td.classList.add('is-empty');
                    i += span;
                });
            });
        });
    }
    function init() {
        labelTables();
        setInterval(labelTables, 1500);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
