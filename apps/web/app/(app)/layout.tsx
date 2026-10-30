'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { Me, MeContext as Ctx } from '@/lib/me';

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<Me | null>(null); const [open, setOpen] = useState(false); const [mega, setMega] = useState<string | null>(null);
  const path = usePathname(); const router = useRouter();
  const slug = path.split('/')[1] || 'dashboard';
  useEffect(() => { api<Me>('/auth/me').then(setMe).catch(() => router.replace('/login')); }, [router]);
  useEffect(() => { setOpen(false); setMega(null); }, [path]);
  if (!me) return <p style={{ padding: 24 }}>Đang tải…</p>;
  const hubOf = Object.entries(me.tabs).find(([, tabs]) => tabs.some((t) => t.pages.some((p) => p.slug === slug)))?.[0];
  const sub = hubOf ? me.tabs[hubOf] : [];
  const link = (s: string) => (s === 'dashboard' ? '/' : `/${s}`);
  return (
    <Ctx.Provider value={me}>
      <div className="dtlx-qldt-shell">
        <header className="dtlx-qldt-sidebar dtlx-qldt-mega">
          <Link href="/" className="dtlx-qldt-brand">Quản lý đào tạo</Link>
          <button className="dtlx-qldt-menu-toggle" onClick={() => setOpen(!open)} aria-label="Menu">☰</button>
          <nav className={`dtlx-qldt-nav${open ? ' is-open' : ''}`}>
            {me.menu.map((g, i) => g.label ? (
              <div key={i} className={`dtlx-qldt-mega-group${g.items.some((it) => it.slug === slug || (hubOf && it.hub === hubOf)) ? ' is-current' : ''}`}>
                <button className="dtlx-qldt-mega-trigger" onClick={() => setMega(mega === g.id ? null : g.id!)}>{g.label}</button>
                {mega === g.id && (
                  <div className="dtlx-qldt-mega-panel"><div className="dtlx-qldt-mega-inner">
                    <div className="dtlx-qldt-mega-intro"><b className="dtlx-qldt-mega-label">{g.label}</b><p className="dtlx-qldt-mega-desc">{g.desc}</p></div>
                    <div className="dtlx-qldt-mega-links">{g.items.map((it) => <Link key={it.slug} href={link(it.slug)} className={it.slug === slug ? 'is-active' : ''}><b>{it.label}</b><small>{it.desc}</small></Link>)}</div>
                  </div></div>
                )}
              </div>
            ) : g.items.map((it) => <Link key={it.slug} href={link(it.slug)} className={`dtlx-qldt-nav-link${it.slug === slug || (it.slug === 'dashboard' && slug === 'dashboard') ? ' is-active' : ''}`}>{it.label}</Link>))}
          </nav>
          <div className="dtlx-qldt-user"><span className="dtlx-qldt-user-avatar dtlx-qldt-user-avatar--empty">{me.name.slice(0, 1)}</span><span style={{ display: 'contents' }}><b className="dtlx-qldt-user-name">{me.name}</b><small className="dtlx-qldt-user-role">{me.roleLabel}</small></span>
            <a className="dtlx-qldt-logout" href="#" onClick={async (e) => { e.preventDefault(); await api('/auth/logout', { method: 'POST', body: {} }); location.href = '/login'; }}>Đăng xuất</a></div>
        </header>
        <div className="dtlx-qldt-body"><main className="dtlx-qldt-main">
          {sub.length > 0 && <div className="dtlx-qldt-tabs dtlx-no-print">{sub.flatMap((t) => t.pages).map((p) => <Link key={p.slug} href={link(p.slug)} className={p.slug === slug ? 'is-active' : ''}>{p.label}</Link>)}</div>}
          {children}
        </main></div>
      </div>
    </Ctx.Provider>
  );
}
