/* Phân trang phía trình duyệt + kẻ sọc (zebra) cho mọi bảng dữ liệu .dtlx-qldt-table.
 * - Bảng đã có phân trang của máy chủ (.dtlx-qldt-pagination cạnh bảng) hoặc có ô nhập/rowspan thì chỉ kẻ sọc, không cắt trang.
 * - Thêm data-no-page vào <table> để tắt phân trang cho riêng bảng đó. */
(function () {
	var PAGE = 20;

	function stripe(rows) {
		var n = 0;
		rows.forEach(function (tr) {
			if (tr.classList.contains('dtlx-row-hidden')) { tr.classList.remove('dtlx-alt'); return; }
			tr.classList.toggle('dtlx-alt', n % 2 === 1);
			n++;
		});
	}

	function pagerNumbers(cur, last) {
		var out = [], i;
		for (i = 1; i <= last; i++) {
			if (i === 1 || i === last || Math.abs(i - cur) <= 1) out.push(i);
			else if (out[out.length - 1] !== '…') out.push('…');
		}
		return out;
	}

	/* Dòng đang chờ duyệt/xử lý (cột "Trạng thái" bắt đầu bằng "Chờ") được tô vàng để người duyệt thấy ngay. */
	var WAIT = 'chờ'.normalize('NFC');
	function highlightPending(table, rows) {
		var norm = function (x) { return String(x || '').normalize('NFC').trim().toLowerCase(); };
		var heads = table.tHead && table.tHead.rows[0] ? Array.prototype.slice.call(table.tHead.rows[0].cells) : [];
		var col = -1;
		heads.forEach(function (th, i) { if (col < 0 && norm(th.textContent) === 'trạng thái'.normalize('NFC')) col = i; });
		if (col < 0) return;
		rows.forEach(function (tr) {
			var td = tr.cells[col], v = td ? norm(td.textContent) : '';
			tr.classList.toggle('dtlx-row-wait', v === WAIT || v.indexOf(WAIT + ' ') === 0);
		});
	}

	function init(table) {
		var body = table.tBodies[0];
		if (!body) return;
		var rows = Array.prototype.slice.call(body.rows);
		highlightPending(table, rows);
		var wrap = table.closest('.dtlx-qldt-table-wrap') || table;
		var serverPaged = !!(wrap.nextElementSibling && wrap.nextElementSibling.classList.contains('dtlx-qldt-pagination'))
			|| !!(table.parentElement && table.parentElement.querySelector(':scope > .dtlx-qldt-pagination'));
		var blocked = table.hasAttribute('data-no-page') || serverPaged
			|| table.querySelector('tbody [rowspan], tbody input, tbody select, tbody textarea');
		if (blocked || rows.length <= PAGE) { stripe(rows); return; }

		var nav = document.createElement('div');
		nav.className = 'dtlx-qldt-pagination dtlx-no-print dtlx-client-pager';
		wrap.parentNode.insertBefore(nav, wrap.nextSibling);
		var last = Math.ceil(rows.length / PAGE), cur = 1;

		function show(p) {
			cur = Math.min(Math.max(1, p), last);
			var from = (cur - 1) * PAGE, to = from + PAGE;
			rows.forEach(function (tr, i) { tr.classList.toggle('dtlx-row-hidden', i < from || i >= to); });
			stripe(rows);
			nav.innerHTML = '';
			function link(label, page, cls) {
				var a = document.createElement('a');
				a.href = '#'; a.textContent = label; if (cls) a.className = cls;
				a.addEventListener('click', function (e) { e.preventDefault(); show(page); });
				nav.appendChild(a);
			}
			if (cur > 1) link('‹ Trước', cur - 1);
			pagerNumbers(cur, last).forEach(function (n) {
				if (n === '…') { var s = document.createElement('span'); s.textContent = '…'; nav.appendChild(s); }
				else link(String(n), n, n === cur ? 'is-active' : '');
			});
			if (cur < last) link('Sau ›', cur + 1);
			var info = document.createElement('span');
			info.className = 'dtlx-pager-info';
			info.textContent = (from + 1) + '–' + Math.min(to, rows.length) + ' / ' + rows.length;
			nav.appendChild(info);
		}
		show(1);
	}

	window.dtlxTables = { init: init };
	function run() { document.querySelectorAll('table.dtlx-qldt-table').forEach(init); }
	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
})();
