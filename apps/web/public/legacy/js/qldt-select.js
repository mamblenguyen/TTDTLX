/* Ô chọn có tìm kiếm cho các danh sách dài trong khu quản lý (không dấu, không phân biệt hoa thường). */
(function () {
    'use strict';
    var MIN_OPTIONS = 0; // moi o chon deu co tim kiem
    var registry = [];
    function norm(text) {
        return String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();
    }
    var openBox = null;
    function closeOpen() { if (openBox) { openBox.close(); openBox = null; } }
    document.addEventListener('click', function (e) { if (openBox && !openBox.root.contains(e.target)) closeOpen(); });

    function enhance(select) {
        if (select.dataset.ssDone || select.multiple || select.size > 1 || select.hasAttribute('data-no-search') || select.closest('[data-no-search]')) return;
        if (select.options.length < MIN_OPTIONS) return;
        select.dataset.ssDone = '1';
        var root = document.createElement('div'); root.className = 'dtlx-ss';
        var button = document.createElement('button'); button.type = 'button'; button.className = 'dtlx-ss-button'; button.setAttribute('aria-haspopup', 'listbox'); button.setAttribute('aria-expanded', 'false');
        var panel = document.createElement('div'); panel.className = 'dtlx-ss-panel'; panel.hidden = true;
        var search = document.createElement('input'); search.type = 'search'; search.className = 'dtlx-ss-search'; search.placeholder = 'Gõ để tìm…'; search.autocomplete = 'off'; search.setAttribute('aria-label', 'Tìm trong danh sách');
        var list = document.createElement('ul'); list.className = 'dtlx-ss-list'; list.setAttribute('role', 'listbox');
        var empty = document.createElement('div'); empty.className = 'dtlx-ss-empty'; empty.textContent = 'Không tìm thấy kết quả.'; empty.hidden = true;
        panel.appendChild(search); panel.appendChild(list); panel.appendChild(empty);
        panel.addEventListener('click', function (e) { e.preventDefault(); }); // khong de <label> bao quanh kich hoat lai nut
        select.parentNode.insertBefore(root, select); root.appendChild(button); root.appendChild(panel); root.appendChild(select);
        select.classList.add('dtlx-ss-native'); select.tabIndex = -1;
        var items = [], active = -1;

        function label() { var o = select.options[select.selectedIndex]; return o ? o.text : ''; }
        function syncButton() {
            var text = label(); if (button.textContent !== text) button.textContent = text || '— Chọn —';
            button.disabled = select.disabled; root.classList.toggle('is-disabled', select.disabled);
        }
        function build() {
            list.replaceChildren(); items = [];
            Array.prototype.forEach.call(select.options, function (o, i) {
                var li = document.createElement('li'); li.setAttribute('role', 'option'); li.textContent = o.text; li.dataset.index = i; li.dataset.key = norm(o.text);
                if (o.disabled) li.className = 'is-disabled'; if (o.selected) li.setAttribute('aria-selected', 'true');
                li.addEventListener('mousedown', function (e) { e.preventDefault(); });
                li.addEventListener('click', function () { if (o.disabled) return; choose(i); });
                list.appendChild(li); items.push(li);
            });
        }
        function filter() {
            var q = norm(search.value), shown = 0;
            items.forEach(function (li) { var ok = !q || li.dataset.key.indexOf(q) >= 0; li.hidden = !ok; if (ok) shown++; });
            empty.hidden = shown > 0; setActive(firstVisible());
        }
        function firstVisible() { for (var i = 0; i < items.length; i++) if (!items[i].hidden && !items[i].classList.contains('is-disabled')) return i; return -1; }
        function setActive(i) {
            if (active >= 0 && items[active]) items[active].classList.remove('is-active');
            active = i; if (i >= 0 && items[i]) { items[i].classList.add('is-active'); items[i].scrollIntoView({block: 'nearest'}); }
        }
        function move(dir) {
            var i = active;
            do { i += dir; } while (i >= 0 && i < items.length && (items[i].hidden || items[i].classList.contains('is-disabled')));
            if (i >= 0 && i < items.length) setActive(i);
        }
        function choose(i) {
            select.selectedIndex = i; select.dispatchEvent(new Event('input', {bubbles: true})); select.dispatchEvent(new Event('change', {bubbles: true}));
            syncButton(); api.close(); openBox = null; button.focus();
        }
        var api = {
            root: root,
            open: function () {
                if (select.disabled) return; closeOpen(); build(); search.value = ''; filter();
                panel.hidden = false; button.setAttribute('aria-expanded', 'true'); openBox = api;
                var sel = items[select.selectedIndex]; if (sel) setActive(select.selectedIndex);
                search.focus();
            },
            close: function () { panel.hidden = true; button.setAttribute('aria-expanded', 'false'); }
        };
        button.addEventListener('click', function () { panel.hidden ? api.open() : (api.close(), openBox = null); });
        button.addEventListener('keydown', function (e) { if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); api.open(); } });
        search.addEventListener('input', filter);
        search.addEventListener('keydown', function (e) {
            if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
            else if (e.key === 'Enter') { e.preventDefault(); if (active >= 0) choose(active); }
            else if (e.key === 'Escape') { e.preventDefault(); api.close(); openBox = null; button.focus(); }
            else if (e.key === 'Tab') { api.close(); openBox = null; }
        });
        new MutationObserver(function () { build(); syncButton(); }).observe(select, {childList: true});
        select.addEventListener('change', syncButton);
        select.addEventListener('invalid', function () { button.focus(); });
        registry.push({select: select, sync: syncButton});
        build(); syncButton();
    }

    // Tim giao vien trong o chon nhieu giao vien cua lop.
    document.addEventListener('input', function (e) {
        var box = e.target && e.target.classList && e.target.classList.contains('dtlx-teacher-search') ? e.target.closest('[data-teacher-picker]') : null;
        if (!box) return;
        var q = norm(e.target.value);
        box.querySelectorAll('.dtlx-teacher-row').forEach(function (row) { row.hidden = q && norm(row.dataset.name).indexOf(q) < 0; });
    });

    function scan(rootNode) { Array.prototype.forEach.call((rootNode || document).querySelectorAll('select'), enhance); }
    function init() {
        scan();
        // Hop thoai / noi dung dung sau khi trang tai (vd: lich tuan) co the them select moi.
        new MutationObserver(function (muts) { muts.forEach(function (m) { Array.prototype.forEach.call(m.addedNodes, function (n) { if (n.nodeType === 1) { if (n.tagName === 'SELECT') enhance(n); else scan(n); } }); }); }).observe(document.body, {childList: true, subtree: true});
        // Chua du so luong luc dau (them option sau): quet lai nhe.
        setInterval(scan, 1500);
        // Gia tri doi bang code (select.value = ...) khong phat su kien: dong bo dinh ky 1 lan cho moi o chon.
        setInterval(function () { registry = registry.filter(function (r) { return document.body.contains(r.select); }); registry.forEach(function (r) { r.sync(); }); }, 400);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
