/* Giao dien dien thoai: moi bang du lieu hien thanh the (nhan: gia tri), khong can cuon ngang.
   Chi gan nhan cho o; viec bo cuc nam trong CSS (@media <= 768px) nen may tinh khong doi. */
(function () {
    'use strict';
    /* Ô có nhiều phần (tên + mã, thanh tiến độ + chú thích…) bọc thành MỘT khối: trong thẻ trên điện thoại ô là flex nên nếu không bọc,
       các phần bị dàn ra giữa/phải lộn xộn. Máy tính: khối này không có kiểu nên không đổi gì. */
    function wrapCell(td) {
        if (td.classList.contains('has-input') || td.classList.contains('is-empty') || td.classList.contains('dtlx-qldt-row-actions') || td.querySelector('.dtlx-cell-body')) return;
        var parts = Array.prototype.filter.call(td.childNodes, function (n) { return n.nodeType === 1 || (n.nodeType === 3 && n.textContent.trim()); });
        if (parts.length < 2) return;
        var w = document.createElement('span'); w.className = 'dtlx-cell-body';
        while (td.firstChild) w.appendChild(td.firstChild);
        td.appendChild(w);
    }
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
                    if (span === 1 && !t.classList.contains('dtlx-qldt-doc-table')) wrapCell(td);
                    i += span;
                });
            });
        });
    }
    /* Bộ lọc: trên điện thoại chỉ hiện một nút "Bộ lọc" (kèm số điều kiện đang áp dụng); bấm mới mở. Nút ẩn trên máy tính (CSS). */
    var FILTERS = [['form.dtlx-qldt-inline-filter[method="get"]:not([hidden])', 'Bộ lọc'], ['form.dtlx-revenue-filter', 'Bộ lọc'], ['form.dtlx-sbc-filter', 'Lọc giáo viên'], ['form.dtlx-bd-export', 'Xuất Excel'], ['#dtlx-calendar .dtlx-calendar-filters', 'Bộ lọc lịch']], fcSeq = 0;
    function activeCount(box) {
        var n = 0;
        Array.prototype.forEach.call(box.querySelectorAll('select'), function (x) { if (x.selectedIndex > 0 && x.value !== '') n++; });
        Array.prototype.forEach.call(box.querySelectorAll('input[type="search"],input[type="text"]'), function (x) { if (x.value.trim()) n++; });
        return n;
    }
    function enhanceFilters() {
        FILTERS.forEach(function (f) {
            Array.prototype.forEach.call(document.querySelectorAll(f[0]), function (box) {
                if (box.dataset.fcDone) return;
                box.dataset.fcDone = '1';
                if (!box.id) box.id = 'dtlx-fc-' + (++fcSeq);
                box.classList.add('dtlx-fc');
                var btn = document.createElement('button');
                btn.type = 'button'; btn.className = 'dtlx-fc-btn'; if (f[1] === 'Xuất Excel') btn.setAttribute('data-kind', 'export'); btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', box.id);
                btn.innerHTML = '<span class="dtlx-fc-label"></span><span class="dtlx-fc-end"><b class="dtlx-fc-count" hidden></b><i class="dtlx-fc-caret" aria-hidden="true"></i></span>';
                btn.querySelector('.dtlx-fc-label').textContent = f[1];
                var cnt = btn.querySelector('.dtlx-fc-count');
                function paint() { var n = activeCount(box); cnt.textContent = n; cnt.hidden = !n; btn.classList.toggle('is-active', n > 0); }
                btn.addEventListener('click', function () { var open = box.classList.toggle('dtlx-fc-open'); btn.setAttribute('aria-expanded', open ? 'true' : 'false'); });
                box.addEventListener('change', paint);
                box.addEventListener('input', paint);
                box.parentNode.insertBefore(btn, box);
                paint();
            });
        });
    }
    function init() {
        enhanceFilters();
        var more = document.querySelector('.dtlx-tabbar-more'), toggle = document.querySelector('.dtlx-qldt-menu-toggle');
        if (more && toggle) more.addEventListener('click', function () { toggle.click(); });
        labelTables();
        setInterval(function () { labelTables(); enhanceFilters(); }, 1500);
        window.dtlxMobile = { refresh: function () { labelTables(); enhanceFilters(); } };
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
