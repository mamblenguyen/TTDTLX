'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Card } from '@/components/ui/Card';
import { adminUrl } from '@/lib/urls';

/** Cài đặt → n8n: cho biết "Môi trường thử" đang bật cho hồ sơ nào (API 1 và 6 chỉ trả hồ sơ thử khi bật) và lối sang nơi tắt/bật. */
export function N8nTestEnvNote() {
  const [s, setS] = useState<{ enabled: boolean; hoSo: string } | null>(null);
  useEffect(() => { void fetch('/api/test-env/status', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then(setS).catch(() => undefined); }, []);
  if (!s) return null;
  return (
    <Card className={`mt-4 ${s.enabled ? 'border-amber-300 bg-amber-50' : ''}`}>
      <p className="m-0 text-sm text-slate-800">
        {s.enabled ? <><strong>Môi trường thử đang BẬT</strong>: việc cho n8n (API 1 và 6) chỉ gồm hồ sơ thử{s.hoSo ? <> ({s.hoSo})</> : null}. </> : <><strong>Môi trường thử đang TẮT</strong>: việc cho n8n trả cho mọi học viên đủ điều kiện. </>}
        <Link href={adminUrl('cai-dat') + '#lich'} className="font-semibold text-brand underline">Bật/tắt ở Cài đặt → Thông báo → Lịch gửi tự động</Link>
      </p>
    </Card>
  );
}
