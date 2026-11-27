(function () {
    'use strict';

    var activeResolve = null;
    var lastFocused = null;

    function ensureDialog() {
        var overlay = document.getElementById('dtlx-dialog-overlay');
        if (overlay) return overlay;

        overlay = document.createElement('div');
        overlay.id = 'dtlx-dialog-overlay';
        overlay.className = 'dtlx-dialog-overlay';
        overlay.hidden = true;
        overlay.innerHTML =
            '<div class="dtlx-dialog" role="dialog" aria-modal="true" aria-labelledby="dtlx-dialog-title" aria-describedby="dtlx-dialog-message">' +
                '<button type="button" class="dtlx-dialog-close" aria-label="Đóng">&times;</button>' +
                '<span class="dtlx-dialog-icon" aria-hidden="true">!</span>' +
                '<h2 id="dtlx-dialog-title">Xác nhận</h2>' +
                '<p id="dtlx-dialog-message"></p>' +
                '<div class="dtlx-dialog-actions">' +
                    '<button type="button" class="dtlx-dialog-btn dtlx-dialog-cancel">Hủy</button>' +
                    '<button type="button" class="dtlx-dialog-btn dtlx-dialog-confirm">Xác nhận</button>' +
                '</div>' +
            '</div>';
        document.body.appendChild(overlay);

        overlay.querySelector('.dtlx-dialog-cancel').addEventListener('click', function () { close(false); });
        overlay.querySelector('.dtlx-dialog-close').addEventListener('click', function () { close(false); });
        overlay.querySelector('.dtlx-dialog-confirm').addEventListener('click', function () { close(true); });
        overlay.addEventListener('click', function (event) {
            if (event.target === overlay) close(false);
        });
        document.addEventListener('keydown', function (event) {
            if (!overlay.hidden && event.key === 'Escape') close(false);
        });
        return overlay;
    }

    function close(result) {
        var overlay = ensureDialog();
        if (overlay.hidden) return;
        overlay.hidden = true;
        document.body.classList.remove('dtlx-dialog-open');
        if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
        var resolve = activeResolve;
        activeResolve = null;
        if (resolve) resolve(result);
    }

    function open(options) {
        var overlay = ensureDialog();
        if (activeResolve) close(false);
        lastFocused = document.activeElement;
        overlay.querySelector('#dtlx-dialog-title').textContent = options.title || 'Xác nhận';
        overlay.querySelector('#dtlx-dialog-message').textContent = options.message || '';
        overlay.querySelector('.dtlx-dialog-icon').textContent = options.type === 'alert' ? 'i' : '!';
        overlay.querySelector('.dtlx-dialog-cancel').hidden = options.type === 'alert';
        overlay.querySelector('.dtlx-dialog-confirm').textContent = options.confirmText || (options.type === 'alert' ? 'Đóng' : 'Xác nhận');
        overlay.classList.toggle('is-danger', options.danger !== false && options.type !== 'alert');
        overlay.hidden = false;
        document.body.classList.add('dtlx-dialog-open');
        window.requestAnimationFrame(function () {
            overlay.querySelector('.dtlx-dialog-confirm').focus();
        });
        return new Promise(function (resolve) { activeResolve = resolve; });
    }

    window.dtlxDialog = {
        confirm: function (message, options) {
            return open(Object.assign({ message: message, type: 'confirm' }, options || {}));
        },
        alert: function (message, options) {
            return open(Object.assign({ message: message, title: 'Thông báo', type: 'alert', danger: false }, options || {}));
        }
    };

    document.addEventListener('click', function (event) {
        var link = event.target.closest('a[data-dtlx-confirm]');
        if (!link) return;
        event.preventDefault();
        window.dtlxDialog.confirm(link.getAttribute('data-dtlx-confirm'), {
            title: link.getAttribute('data-dtlx-confirm-title') || 'Xác nhận thao tác',
            confirmText: link.getAttribute('data-dtlx-confirm-button') || 'Xác nhận'
        }).then(function (accepted) {
            if (accepted) window.location.href = link.href;
        });
    });

    // Nút gửi biểu mẫu có data-dtlx-confirm: hỏi bằng popup rồi mới gửi (kèm đúng nút đã bấm).
    document.addEventListener('click', function (event) {
        var btn = event.target.closest('button[data-dtlx-confirm]');
        if (!btn || !btn.form) return;
        event.preventDefault();
        window.dtlxDialog.confirm(btn.getAttribute('data-dtlx-confirm'), {
            title: btn.getAttribute('data-dtlx-confirm-title') || 'Xác nhận thao tác',
            confirmText: btn.getAttribute('data-dtlx-confirm-button') || 'Xác nhận',
            danger: btn.getAttribute('data-dtlx-confirm-danger') !== '0'
        }).then(function (accepted) {
            if (!accepted) return;
            if (typeof btn.form.requestSubmit === 'function') btn.form.requestSubmit(btn);
            else btn.form.submit();
        });
    });

    document.addEventListener('submit', function (event) {
        var form = event.target.closest('form[data-dtlx-confirm]');
        if (!form || form.dataset.dtlxConfirmed === '1') return;
        event.preventDefault();
        window.dtlxDialog.confirm(form.getAttribute('data-dtlx-confirm'), {
            title: form.getAttribute('data-dtlx-confirm-title') || 'Xác nhận thao tác',
            confirmText: form.getAttribute('data-dtlx-confirm-button') || 'Xác nhận'
        }).then(function (accepted) {
            if (!accepted) return;
            form.dataset.dtlxConfirmed = '1';
            if (typeof form.requestSubmit === 'function') form.requestSubmit(event.submitter || undefined);
            else form.submit();
        });
    });
})();
