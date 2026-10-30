# Nối trang chi tiết / in đơn vào view hoc-vien (chạy một lần).
import os
p = os.path.join(os.path.dirname(__file__), '..', 'apps', 'web', 'lib', 'qldt', 'views', 'hoc-vien.ts')
s = open(p, encoding='utf-8').read()
s = s.replace("import { render as renderForm, saveDraft } from './hoc-vien-form';", "import { render as renderForm, saveDraft } from './hoc-vien-form';\nimport { detail as renderDetail, printForm } from './hoc-vien-detail';")
old = "    if (['xem', 'in-don'].includes(action)) return layoutStart(c, 'hoc-vien', 'Học viên') + flash(c) + notPorted('Chi tiết hồ sơ học viên') + layoutEnd(); // TODO Bước 1c"
new = """    if (action === 'xem' || action === 'in-don') {
      const body = action === 'xem' ? await renderDetail(c, id) : await printForm(c, id, c.q.get('mau') === 'xi' ? 'xi' : 'x');
      return layoutStart(c, 'hoc-vien', 'Học viên') + flash(c) + (body ?? '') + layoutEnd();
    }"""
assert old in s
s = s.replace(old, new)
s = s.replace("import { flash, layoutEnd, layoutStart, notPorted } from '../layout';", "import { flash, layoutEnd, layoutStart } from '../layout';")
open(p, 'w', encoding='utf-8').write(s)
print('ok')
