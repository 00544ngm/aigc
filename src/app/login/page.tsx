'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabaseClient';

type RememberedLogin = {
  username: string;
  password: string;
  updatedAt: number;
};

const REMEMBER_KEY = 'sanhe.remembered.logins';

function readRemembered(): RememberedLogin[] {
  if (typeof window === 'undefined') return [];
  try {
    const parsed = JSON.parse(window.localStorage.getItem(REMEMBER_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter((item) => item?.username && item?.password) : [];
  } catch {
    return [];
  }
}

function writeRemembered(items: RememberedLogin[]) {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(REMEMBER_KEY, JSON.stringify(items.slice(0, 8)));
}

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [remembered, setRemembered] = useState<RememberedLogin[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const items = readRemembered();
    setRemembered(items);
    if (items[0]) {
      setUsername(items[0].username);
      setPassword(items[0].password);
      setRemember(true);
    }
  }, []);

  const selectedRemembered = useMemo(
    () => remembered.find((item) => item.username === username) || null,
    [remembered, username]
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    const { error } = await supabase.auth.signInWithPassword({ username, password });
    setLoading(false);
    if (error) {
      setError(error.message || '登录失败');
      return;
    }
    if (remember) {
      const next = [
        { username: username.trim().toLowerCase(), password, updatedAt: Date.now() },
        ...remembered.filter((item) => item.username !== username.trim().toLowerCase()),
      ];
      setRemembered(next);
      writeRemembered(next);
    }
    router.push('/workspace');
  }

  function selectRemembered(value: string) {
    const item = remembered.find((entry) => entry.username === value);
    if (!item) return;
    setUsername(item.username);
    setPassword(item.password);
    setRemember(true);
  }

  function deleteRemembered() {
    const next = remembered.filter((item) => item.username !== username);
    setRemembered(next);
    writeRemembered(next);
    if (selectedRemembered) {
      setUsername('');
      setPassword('');
      setRemember(false);
    }
  }

  return (
    <main style={styles.page}>
      <div style={styles.gridBg} />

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

        <label style={styles.label}>USERNAME</label>
        <input
          style={styles.input}
          value={username}
          onChange={(e) => setUsername(e.target.value.trim().toLowerCase())}
          placeholder="员工用户名"
          type="text"
          onFocus={(e) => (e.currentTarget.style.borderColor = 'var(--accent)')}
          onBlur={(e) => (e.currentTarget.style.borderColor = 'var(--line-strong)')}
        />

        {remembered.length ? (
          <div style={styles.rememberRow}>
            <select
              style={styles.rememberSelect}
              value={selectedRemembered?.username || ''}
              onChange={(e) => selectRemembered(e.target.value)}
            >
              <option value="">最近账号</option>
              {remembered.map((item) => (
                <option key={item.username} value={item.username}>{item.username}</option>
              ))}
            </select>
            <button type="button" style={styles.deleteSaved} onClick={deleteRemembered} disabled={!selectedRemembered}>
              删除
            </button>
          </div>
        ) : null}

        <div style={{ height: 18 }} />

        <label style={styles.label}>PASSWORD</label>
        <input
          style={styles.input}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="密码"
          type="password"
          onFocus={(e) => (e.currentTarget.style.borderColor = 'var(--accent)')}
          onBlur={(e) => (e.currentTarget.style.borderColor = 'var(--line-strong)')}
        />

        <label style={styles.checkRow}>
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          <span>记住账号密码</span>
        </label>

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
    background: 'transparent',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
    position: 'relative',
    overflow: 'hidden',
    fontFamily: 'var(--font-ui)',
  },
  gridBg: {
    position: 'absolute',
    inset: 0,
    backgroundImage:
      'linear-gradient(var(--line) 1px, transparent 1px), linear-gradient(90deg, var(--line) 1px, transparent 1px), radial-gradient(circle, rgb(var(--white-rgb) / .045) 1px, transparent 1.4px)',
    backgroundSize: '32px 32px',
    pointerEvents: 'none',
    opacity: 0.42,
  },
  card: {
    position: 'relative',
    width: '100%',
    maxWidth: 400,
    background:
      'linear-gradient(145deg, color-mix(in srgb, var(--bg-2) 88%, var(--clear)) 0%, color-mix(in srgb, var(--bg-0) 82%, var(--clear)) 100%)',
    backdropFilter: 'blur(20px) saturate(120%)',
    WebkitBackdropFilter: 'blur(20px) saturate(120%)',
    border: '1px solid var(--line)',
    borderRadius: 'var(--radius-xl)',
    padding: '38px 34px',
    boxShadow: 'var(--shadow-panel)',
  },
  cardTopLine: {
    position: 'absolute',
    top: 0,
    left: '20%',
    right: '20%',
    height: 1,
    background:
      'linear-gradient(90deg, var(--clear) 0%, var(--accent) 50%, var(--clear) 100%)',
  },
  cardBottomLine: {
    position: 'absolute',
    bottom: 0,
    left: '30%',
    right: '30%',
    height: 1,
    background:
      'linear-gradient(90deg, var(--clear) 0%, var(--line-strong) 50%, var(--clear) 100%)',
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
    background: 'var(--accent-glow)',
    filter: 'blur(5px)',
  },
  dot: {
    position: 'absolute',
    inset: 0,
    borderRadius: '50%',
    background: 'var(--accent)',
    boxShadow: '0 0 12px var(--accent-glow)',
  },
  brand: {
    color: 'var(--text-hi)',
    fontSize: 24,
    fontWeight: 600,
    letterSpacing: 1,
    background: 'linear-gradient(180deg, var(--text-hi) 0%, var(--text-lo) 100%)',
    WebkitBackgroundClip: 'text',
    backgroundClip: 'text',
    WebkitTextFillColor: 'transparent',
  },
  badge: {
    color: 'var(--accent-hi)',
    fontSize: 13,
    fontWeight: 500,
    letterSpacing: 2,
    padding: '3px 10px',
    border: '1px solid var(--line-hot)',
    borderRadius: 6,
    background: 'var(--accent-soft)',
  },
  label: {
    display: 'block',
    color: 'var(--text-lo)',
    fontSize: 11,
    marginBottom: 10,
    fontWeight: 500,
    letterSpacing: 1.5,
    textTransform: 'uppercase',
  },
  input: {
    width: '100%',
    background:
      'linear-gradient(180deg, color-mix(in srgb, var(--bg-1) 78%, var(--clear)) 0%, color-mix(in srgb, var(--bg-0) 74%, var(--clear)) 100%)',
    border: '1px solid var(--line-strong)',
    borderRadius: 'var(--radius-sm)',
    padding: '13px 16px',
    color: 'var(--text-hi)',
    fontSize: 14,
    boxShadow: 'inset 0 1px 0 rgb(var(--white-rgb) / .035)',
    outline: 'none',
    boxSizing: 'border-box',
    transition: 'border-color 0.2s',
  },
  rememberRow: {
    display: 'grid',
    gridTemplateColumns: '1fr auto',
    gap: 8,
    marginTop: 8,
  },
  rememberSelect: {
    background: 'var(--panel-glass)',
    border: '1px solid var(--line-strong)',
    borderRadius: 'var(--radius-sm)',
    color: 'var(--text-hi)',
    padding: '9px 10px',
    outline: 'none',
  },
  deleteSaved: {
    background: 'color-mix(in srgb, var(--status-danger) 10%, var(--bg-1))',
    border: '1px solid color-mix(in srgb, var(--status-danger) 28%, var(--line))',
    color: 'var(--status-danger)',
    borderRadius: 'var(--radius-sm)',
    padding: '0 12px',
    cursor: 'pointer',
  },
  checkRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    marginTop: 14,
    color: 'var(--text-lo)',
    fontSize: 12,
  },
  error: {
    color: 'var(--status-danger)',
    fontSize: 12,
    margin: '14px 0 0',
    padding: '8px 12px',
    background: 'color-mix(in srgb, var(--status-danger) 8%, var(--bg-1))',
    border: '1px solid color-mix(in srgb, var(--status-danger) 24%, var(--line))',
    borderRadius: 'var(--radius-sm)',
  },
  btn: {
    width: '100%',
    marginTop: 28,
    background: 'linear-gradient(180deg, var(--accent-hi) 0%, var(--accent) 100%)',
    color: 'var(--accent-ink)',
    textAlign: 'center',
    padding: 13,
    borderRadius: 'var(--radius-sm)',
    fontWeight: 800,
    fontSize: 15,
    letterSpacing: 2,
    boxShadow: '0 8px 20px var(--accent-glow), inset 0 1px 0 rgb(var(--white-rgb) / .30)',
    border: '1px solid var(--line-hot)',
    cursor: 'pointer',
  },
  btnDisabled: {
    width: '100%',
    marginTop: 28,
    background: 'linear-gradient(180deg, color-mix(in srgb, var(--accent) 16%, var(--bg-2)) 0%, var(--bg-1) 100%)',
    color: 'var(--text-lo)',
    textAlign: 'center',
    padding: 13,
    borderRadius: 'var(--radius-sm)',
    fontWeight: 600,
    fontSize: 15,
    letterSpacing: 2,
    border: '1px solid var(--line)',
    cursor: 'not-allowed',
  },
  footer: {
    position: 'relative',
    textAlign: 'center',
    marginTop: 28,
    color: 'var(--text-lo)',
    fontSize: 11,
    letterSpacing: 4,
    fontWeight: 500,
  },
};
