'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabaseClient';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setLoading(false);
    if (error) {
      setError(error.message || '登录失败');
      return;
    }
    router.push('/workspace');
  }

  return (
    <main style={styles.page}>
      <div style={styles.gridBg} />
      <div style={styles.glowOrange} />
      <div style={styles.glowDark} />

      <form onSubmit={submit} style={styles.card}>
        <div style={styles.cardTopLine} />

        <div style={styles.logoRow}>
          <div style={styles.dotWrap}>
            <span style={styles.dotGlow} />
            <span style={styles.dot} />
          </div>
          <span style={styles.brand}>SANHE-AI</span>
          <span style={styles.badge}>助手</span>
        </div>

        <label style={styles.label}>EMAIL</label>
        <input
          style={styles.input}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="员工邮箱"
          type="email"
          onFocus={(e) => (e.currentTarget.style.borderColor = 'rgba(255,140,50,0.5)')}
          onBlur={(e) => (e.currentTarget.style.borderColor = 'rgba(255,255,255,0.08)')}
        />

        <div style={{ height: 18 }} />

        <label style={styles.label}>PASSWORD</label>
        <input
          style={styles.input}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="密码"
          type="password"
          onFocus={(e) => (e.currentTarget.style.borderColor = 'rgba(255,140,50,0.5)')}
          onBlur={(e) => (e.currentTarget.style.borderColor = 'rgba(255,255,255,0.08)')}
        />

        {error && <p style={styles.error}>{error}</p>}

        <button type="submit" disabled={loading} style={loading ? styles.btnDisabled : styles.btn}>
          {loading ? '登 录 中 ...' : '登 录'}
        </button>

        <div style={styles.cardBottomLine} />
      </form>

      <div style={styles.footer}>SANHE INTERNAL · AI WORKSTATION</div>
    </main>
  );
}

const styles: Record<string, React.CSSProperties> = {
  page: {
    minHeight: '100vh',
    background: '#050507',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
    position: 'relative',
    overflow: 'hidden',
    fontFamily: '-apple-system, "Segoe UI", system-ui, sans-serif',
  },
  gridBg: {
    position: 'absolute',
    inset: 0,
    backgroundImage:
      'linear-gradient(rgba(255,140,50,0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(255,140,50,0.04) 1px, transparent 1px)',
    backgroundSize: '32px 32px',
    pointerEvents: 'none',
    maskImage: 'radial-gradient(ellipse 70% 60% at center, black 30%, transparent 100%)',
    WebkitMaskImage: 'radial-gradient(ellipse 70% 60% at center, black 30%, transparent 100%)',
  },
  glowOrange: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    transform: 'translate(-50%, -50%)',
    width: 700,
    height: 700,
    background: 'radial-gradient(circle, rgba(255,120,40,0.08) 0%, rgba(255,120,40,0) 60%)',
    pointerEvents: 'none',
  },
  glowDark: {
    position: 'absolute',
    top: -200,
    left: -150,
    width: 500,
    height: 500,
    background: 'radial-gradient(circle, rgba(180,90,20,0.15) 0%, rgba(180,90,20,0) 70%)',
    pointerEvents: 'none',
  },
  card: {
    position: 'relative',
    width: '100%',
    maxWidth: 400,
    background: 'linear-gradient(145deg, rgba(28,28,32,0.85) 0%, rgba(15,15,18,0.92) 100%)',
    backdropFilter: 'blur(24px)',
    WebkitBackdropFilter: 'blur(24px)',
    border: '1px solid rgba(255,255,255,0.06)',
    borderRadius: 18,
    padding: '38px 34px',
    boxShadow: '0 30px 80px rgba(0,0,0,0.7), inset 0 1px 0 rgba(255,255,255,0.04)',
  },
  cardTopLine: {
    position: 'absolute',
    top: 0,
    left: '20%',
    right: '20%',
    height: 1,
    background:
      'linear-gradient(90deg, transparent 0%, rgba(255,140,50,0.5) 50%, transparent 100%)',
  },
  cardBottomLine: {
    position: 'absolute',
    bottom: 0,
    left: '30%',
    right: '30%',
    height: 1,
    background:
      'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.1) 50%, transparent 100%)',
  },
  logoRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    marginBottom: 32,
  },
  dotWrap: {
    position: 'relative',
    width: 10,
    height: 10,
  },
  dotGlow: {
    position: 'absolute',
    inset: -6,
    borderRadius: '50%',
    background: 'rgba(255,140,50,0.35)',
    filter: 'blur(6px)',
  },
  dot: {
    position: 'absolute',
    inset: 0,
    borderRadius: '50%',
    background: '#ff8c32',
    boxShadow: '0 0 16px rgba(255,140,50,1), 0 0 32px rgba(255,140,50,0.5)',
  },
  brand: {
    color: '#ffffff',
    fontSize: 24,
    fontWeight: 600,
    letterSpacing: 1,
    background: 'linear-gradient(180deg, #ffffff 0%, #c0c0c8 100%)',
    WebkitBackgroundClip: 'text',
    backgroundClip: 'text',
    WebkitTextFillColor: 'transparent',
  },
  badge: {
    color: '#ff8c32',
    fontSize: 13,
    fontWeight: 500,
    letterSpacing: 2,
    padding: '3px 10px',
    border: '1px solid rgba(255,140,50,0.4)',
    borderRadius: 4,
    background: 'rgba(255,140,50,0.08)',
  },
  label: {
    display: 'block',
    color: 'rgba(255,255,255,0.45)',
    fontSize: 11,
    marginBottom: 10,
    fontWeight: 500,
    letterSpacing: 1.5,
    textTransform: 'uppercase',
  },
  input: {
    width: '100%',
    background:
      'linear-gradient(180deg, rgba(0,0,0,0.4) 0%, rgba(255,255,255,0.02) 100%)',
    border: '1px solid rgba(255,255,255,0.08)',
    borderRadius: 8,
    padding: '13px 16px',
    color: '#ffffff',
    fontSize: 14,
    boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.4)',
    outline: 'none',
    boxSizing: 'border-box',
    transition: 'border-color 0.2s',
  },
  error: {
    color: '#ff6b6b',
    fontSize: 12,
    margin: '14px 0 0',
    padding: '8px 12px',
    background: 'rgba(255,80,80,0.08)',
    border: '1px solid rgba(255,80,80,0.2)',
    borderRadius: 6,
  },
  btn: {
    width: '100%',
    marginTop: 28,
    background: 'linear-gradient(180deg, #ff9540 0%, #e66a18 100%)',
    color: 'white',
    textAlign: 'center',
    padding: 13,
    borderRadius: 8,
    fontWeight: 600,
    fontSize: 15,
    letterSpacing: 2,
    boxShadow: '0 8px 24px rgba(255,140,50,0.35), inset 0 1px 0 rgba(255,255,255,0.3)',
    border: '1px solid rgba(255,140,50,0.6)',
    cursor: 'pointer',
  },
  btnDisabled: {
    width: '100%',
    marginTop: 28,
    background: 'linear-gradient(180deg, #5a4030 0%, #3a2818 100%)',
    color: 'rgba(255,255,255,0.6)',
    textAlign: 'center',
    padding: 13,
    borderRadius: 8,
    fontWeight: 600,
    fontSize: 15,
    letterSpacing: 2,
    border: '1px solid rgba(255,140,50,0.2)',
    cursor: 'not-allowed',
  },
  footer: {
    position: 'relative',
    textAlign: 'center',
    marginTop: 28,
    color: 'rgba(255,255,255,0.25)',
    fontSize: 11,
    letterSpacing: 4,
    fontWeight: 500,
  },
};
