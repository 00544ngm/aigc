'use client';

import React from 'react';
import { supabase } from '@/lib/supabaseClient';
import { useRouter } from 'next/navigation';

export const Header = React.memo(function Header({ title, role }: { title: string; role?: string }) {
  const router = useRouter();
  async function logout() {
    await supabase.auth.signOut();
    router.push('/login');
  }
  return (
    <div className="header">
      <div className="logo">
        <span className="logo-dot" />
        <span>SANHE</span>
        <span className="badge">三合跨境内部专用版</span>
        <span style={{ color: '#94a3b8', fontSize: 13 }}>{title}</span>
      </div>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        {role && <span className="badge">{role}</span>}
        <button className="btn secondary small" onClick={() => router.push('/workspace')}>🎨 工作台</button>
        <button className="btn secondary small" onClick={() => router.push('/admin')}>⚙️ 后台</button>
        <button className="btn small" onClick={logout}>🚪 退出</button>
      </div>
    </div>
  );
});
