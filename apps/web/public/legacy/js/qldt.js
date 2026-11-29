/* Lớp Tailwind của nút (sinh từ bộ kiểm chứng kiểu hiển thị) dùng cho nút do script tạo ra. */
window.DTLX_BTN = {
  "base": "inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]",
  "primary": "inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]",
  "sm": "inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]",
  "primarySm": "inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:34px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]"
};
(function () {
    'use strict';
    function ready(fn) {
        if (document.readyState !== 'loading') fn();
        else document.addEventListener('DOMContentLoaded', fn);
    }
    ready(function () {
        document.addEventListener('change', function (event) {
            var input = event.target;
            if (!input.matches('input[type="checkbox"][name^="docs["][name$="[direct]"]')) return;
            var row = input.closest('tr');
            var details = row && row.querySelector('.dtlx-qldt-doc-details');
            if (input.checked && details) details.open = true;
            var verified = row && row.querySelector('input[name$="[verified]"]');
            if (!input.checked && verified) verified.checked = false;
        });
        var toggle = document.querySelector('.dtlx-qldt-menu-toggle');
        var sidebar = document.querySelector('.dtlx-qldt-sidebar');
        var backdrop = document.querySelector('.dtlx-qldt-sidebar-backdrop');
        function setMenu(open) {
            if (!toggle || !sidebar || !backdrop) return;
            sidebar.classList.toggle('is-open', open);
            backdrop.hidden = !open;
            toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
            document.body.classList.toggle('dtlx-qldt-menu-open', open);
        }
        if (toggle) toggle.addEventListener('click', function () { setMenu(!sidebar.classList.contains('is-open')); });
        if (backdrop) backdrop.addEventListener('click', function () { setMenu(false); });
        window.addEventListener('resize', function () { if (window.innerWidth > 900) setMenu(false); });

        // Mega menu: desktop mo bang khi di chuot hoac bam, mobile (ngan keo)
        // thi bam de xo tung nhom. Nhom chua trang hien tai mo san tren mobile.
        var mega = document.querySelector('.dtlx-qldt-mega');
        var megaGroups = mega ? Array.prototype.slice.call(mega.querySelectorAll('.dtlx-qldt-mega-group')) : [];
        function isDrawer() { return window.innerWidth <= 900; }
        function setGroup(group, open) {
            group.classList.toggle('is-open', open);
            if (!open) { group.removeAttribute('data-hover'); clearTimeout(group._dtlxTimer); }
            var trigger = group.querySelector('.dtlx-qldt-mega-trigger');
            if (trigger) trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
        }
        function closeGroups(except) {
            megaGroups.forEach(function (group) { if (group !== except) setGroup(group, false); });
        }
        if (mega && megaGroups.length) {
            mega.classList.add('is-enhanced');
            megaGroups.forEach(function (group) {
                var trigger = group.querySelector('.dtlx-qldt-mega-trigger');
                if (!trigger) return;
                trigger.addEventListener('click', function () {
                    if (isDrawer()) { setGroup(group, !group.classList.contains('is-open')); return; }
                    // Dang mo do di chuot thi lan bam nay "ghim" bang lai, khong dong.
                    if (group.getAttribute('data-hover')) { group.removeAttribute('data-hover'); return; }
                    var open = !group.classList.contains('is-open');
                    closeGroups(group);
                    setGroup(group, open);
                });
                group.addEventListener('pointerenter', function (event) {
                    if (event.pointerType !== 'mouse' || isDrawer()) return;
                    clearTimeout(group._dtlxTimer);
                    if (group.classList.contains('is-open')) return;
                    closeGroups(group);
                    setGroup(group, true);
                    group.setAttribute('data-hover', '1');
                });
                group.addEventListener('pointerleave', function (event) {
                    if (event.pointerType !== 'mouse' || isDrawer() || !group.getAttribute('data-hover')) return;
                    group._dtlxTimer = setTimeout(function () { setGroup(group, false); }, 180);
                });
            });
            document.addEventListener('click', function (event) {
                if (!isDrawer() && !mega.contains(event.target)) closeGroups();
            });
            document.addEventListener('keydown', function (event) {
                if (event.key !== 'Escape') return;
                var openGroup = megaGroups.filter(function (group) { return group.classList.contains('is-open'); })[0];
                if (!isDrawer() && openGroup) {
                    closeGroups();
                    var trigger = openGroup.querySelector('.dtlx-qldt-mega-trigger');
                    if (trigger) trigger.focus();
                } else if (sidebar && sidebar.classList.contains('is-open')) {
                    setMenu(false);
                    if (toggle) toggle.focus();
                }
            });
            if (isDrawer()) megaGroups.forEach(function (group) { if (group.classList.contains('is-current')) setGroup(group, true); });
            var megaWasDrawer = isDrawer();
            window.addEventListener('resize', function () {
                var drawerNow = isDrawer();
                if (drawerNow === megaWasDrawer) return;
                megaWasDrawer = drawerNow;
                closeGroups();
                if (drawerNow) megaGroups.forEach(function (group) { if (group.classList.contains('is-current')) setGroup(group, true); });
            });
        }

        // List first: action buttons open one independent form at a time.
        var main = document.querySelector('.dtlx-qldt-main');
        if (main) {
            var groups = new Map();
            main.querySelectorAll('form.dtlx-qldt-form').forEach(function (form) {
                var card = form.closest('.dtlx-qldt-card');
                if (!card || !card.querySelector('h2, h3') || card.parentElement.closest('form')) return;
                var parent = card.parentElement;
                if (!groups.has(parent)) groups.set(parent, []);
                if (groups.get(parent).indexOf(card) < 0) groups.get(parent).push(card);
            });
            groups.forEach(function (cards, parent) {
                var pageParams = new URLSearchParams(window.location.search);
                var hasList = Array.from(parent.querySelectorAll('table')).some(function (table) {
                    return !cards.some(function (card) { return card.contains(table); });
                });
                if (cards.length < 2 && (!hasList || pageParams.has('action'))) return;
                var groupIndex = main.querySelectorAll('.dtlx-qldt-form-workspace').length;
                var original = Array.from(parent.children);
                var wrapper = document.createElement('section');
                wrapper.className = 'dtlx-qldt-form-workspace';
                var listing = document.createElement('div');
                listing.className = 'dtlx-qldt-list-view';
                var actions = document.createElement('div');
                actions.className = 'dtlx-qldt-list-actions';
                actions.setAttribute('aria-label', 'Thao tác danh sách');
                listing.appendChild(actions);
                var back = document.createElement('button');
                back.type = 'button';
                back.className = 'dtlx-qldt-btn dtlx-qldt-back-list ' + window.DTLX_BTN.base;
                back.textContent = '← Quay lại danh sách';
                parent.insertBefore(wrapper, cards[0]);
                wrapper.appendChild(listing);
                wrapper.appendChild(back);
                var buttons = [];
                function show(index, focus) {
                    listing.hidden = index >= 0;
                    back.hidden = index < 0;
                    cards.forEach(function (card, i) { card.hidden = i !== index; });
                    if (focus && index >= 0) {
                        var heading = cards[index].querySelector('h2, h3');
                        heading.tabIndex = -1;
                        heading.focus();
                    }
                }
                var lastIndex = 0;
                back.addEventListener('click', function () {
                    show(-1, false);
                    buttons[lastIndex].focus();
                });
                // Keep list tables, filters and supporting content in their original order.
                original.forEach(function (node) {
                    if (cards.indexOf(node) >= 0 || node.matches('h1, .dtlx-qldt-flash, .dtlx-qldt-tabs, .dtlx-qldt-subtabs, a, script, style')) return;
                    listing.appendChild(node);
                });
                cards.forEach(function (card, index) {
                    var heading = card.querySelector('h2, h3');
                    var button = document.createElement('button');
                    button.type = 'button';
                    button.className = 'dtlx-qldt-btn dtlx-qldt-btn-primary dtlx-qldt-open-form ' + window.DTLX_BTN.primary;
                    button.textContent = heading.textContent.trim();
                    if (!card.id) card.id = 'dtlx-form-view-' + groupIndex + '-' + index;
                    button.setAttribute('aria-controls', card.id);
                    buttons.push(button);
                    actions.appendChild(button);
                    wrapper.appendChild(card);
                    button.addEventListener('click', function () { lastIndex = index; show(index, true); });
                    card.addEventListener('invalid', function () { lastIndex = index; show(index, false); }, true);
                });
                // Normal entry and successful saves return to the list; explicit GET editors still open.
                var selected = -1;
                var params = new URLSearchParams(window.location.search);
                params.forEach(function (value, name) {
                    if (!/_id$/.test(name) || !value) return;
                    cards.forEach(function (card, i) {
                        card.querySelectorAll('input[type="hidden"]').forEach(function (input) {
                            if (input.name === name && input.value === value) selected = i;
                        });
                    });
                });
                function revealHash() {
                    var target = document.getElementById(window.location.hash.slice(1));
                    if (target) cards.forEach(function (card, i) {
                        if (card.contains(target)) { lastIndex = i; show(i, false); }
                    });
                }
                lastIndex = selected < 0 ? 0 : selected;
                show(selected, false);
                revealHash();
                window.addEventListener('hashchange', revealHash);
            });
        }

        document.querySelectorAll('[data-dtlx-chart]').forEach(function (canvas) {
            var labels = JSON.parse(canvas.dataset.labels || '[]');
            var values = JSON.parse(canvas.dataset.values || '[]').map(Number);
            var ctx = canvas.getContext('2d'), bars = [], hover = -1, unit = canvas.dataset.unit || '';
            var tip = document.createElement('div'); tip.className = 'dtlx-chart-tip'; tip.hidden = true; canvas.parentElement.style.position = 'relative'; canvas.parentElement.appendChild(tip);
            function fmt(v) { return Number(v).toLocaleString('vi-VN') + (unit ? ' ' + unit : ''); }
            function draw() {
                bars = [];
                var rect = canvas.parentElement.getBoundingClientRect();
                var ratio = window.devicePixelRatio || 1;
                var width = Math.max(280, rect.width);
                var height = 260;
                canvas.width = width * ratio; canvas.height = height * ratio;
                canvas.style.width = width + 'px'; canvas.style.height = height + 'px';
                ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
                ctx.clearRect(0, 0, width, height);
                var pad = {l:42,r:18,t:18,b:42}, cw=width-pad.l-pad.r, ch=height-pad.t-pad.b;
                var max = Math.max.apply(null, values.concat([1]));
                ctx.strokeStyle='#e4e8f0';ctx.fillStyle='#6b7280';ctx.font='12px sans-serif';
                for(var i=0;i<=4;i++){var y=pad.t+ch*i/4;ctx.beginPath();ctx.moveTo(pad.l,y);ctx.lineTo(width-pad.r,y);ctx.stroke();ctx.fillText(Math.round(max*(4-i)/4),4,y+4);}
                var gap=cw/Math.max(values.length,1),bar=Math.min(46,gap*.6);
                values.forEach(function(v,i){var x=pad.l+gap*i+(gap-bar)/2,h=ch*v/max,y=pad.t+ch-h;var grad=ctx.createLinearGradient(0,y,0,pad.t+ch);grad.addColorStop(0,'#1e4fd8');grad.addColorStop(1,'#6f8ff0');bars.push({x:x,y:y,w:bar,h:h,i:i});ctx.fillStyle=i===hover?'#0d2b6b':grad;ctx.fillRect(x,y,bar,h);ctx.fillStyle='#374151';ctx.textAlign='center';if(i%Math.max(1,Math.ceil(42/gap))===0)ctx.fillText(labels[i]||'',x+bar/2,height-16);});
            }
            function at(e) { var r = canvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top; for (var k = 0; k < bars.length; k++) { var b = bars[k]; if (mx >= b.x - 2 && mx <= b.x + b.w + 2 && my >= b.y - 6 && my <= b.y + b.h + 6) return b; } return null; }
            canvas.addEventListener('mousemove', function (e) {
                var b = at(e), idx = b ? b.i : -1;
                canvas.style.cursor = b ? 'pointer' : 'default';
                if (idx !== hover) { hover = idx; draw(); }
                if (!b) { tip.hidden = true; return; }
                var pr = canvas.parentElement.getBoundingClientRect(), r = canvas.getBoundingClientRect();
                tip.innerHTML = '<strong>' + String(labels[b.i] || '').replace(/</g, '&lt;') + '</strong><br>' + fmt(values[b.i]);
                tip.hidden = false;
                var left = r.left - pr.left + b.x + b.w / 2 - tip.offsetWidth / 2, top = r.top - pr.top + b.y - tip.offsetHeight - 8;
                tip.style.left = Math.max(0, Math.min(left, pr.width - tip.offsetWidth)) + 'px'; tip.style.top = Math.max(0, top) + 'px';
            });
            canvas.addEventListener('mouseleave', function () { tip.hidden = true; if (hover !== -1) { hover = -1; draw(); } });
            draw(); var timer; window.addEventListener('resize',function(){clearTimeout(timer);timer=setTimeout(draw,100);});
        });
        document.querySelectorAll('.dtlx-signature-form').forEach(function (form) {
            var canvas=form.querySelector('.dtlx-signature-pad'),input=form.querySelector('[name="signature_data"]'),clear=form.querySelector('.dtlx-signature-clear');
            if(!canvas||!input)return;var ctx=canvas.getContext('2d'),drawing=false,hasInk=false;
            ctx.lineWidth=2.4;ctx.lineCap='round';ctx.strokeStyle='#102a62';
            function point(e){var r=canvas.getBoundingClientRect(),p=e.touches?e.touches[0]:e;return{x:(p.clientX-r.left)*canvas.width/r.width,y:(p.clientY-r.top)*canvas.height/r.height};}
            function start(e){drawing=true;var p=point(e);ctx.beginPath();ctx.moveTo(p.x,p.y);e.preventDefault();}
            function move(e){if(!drawing)return;var p=point(e);ctx.lineTo(p.x,p.y);ctx.stroke();hasInk=true;e.preventDefault();}
            function end(){drawing=false;}
            canvas.addEventListener('mousedown',start);canvas.addEventListener('mousemove',move);window.addEventListener('mouseup',end);canvas.addEventListener('touchstart',start,{passive:false});canvas.addEventListener('touchmove',move,{passive:false});canvas.addEventListener('touchend',end);
            if(clear)clear.addEventListener('click',function(){ctx.clearRect(0,0,canvas.width,canvas.height);hasInk=false;input.value='';});
            form.addEventListener('submit',function(e){if(!hasInk){e.preventDefault();window.dtlxDialog.alert('Vui lòng ký trong khung trước khi xác nhận.');return;}input.value=canvas.toDataURL('image/png');});
        });
    });
}());
