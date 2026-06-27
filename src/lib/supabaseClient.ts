'use client';

type AuthSession = {
  access_token: string;
  user: {
    id: string;
    username: string;
  };
};

type AuthError = { message: string };
type AuthListener = (event: 'SIGNED_IN' | 'SIGNED_OUT' | 'TOKEN_REFRESHED', session: AuthSession | null) => void;

const SESSION_KEY = 'sanhe.auth.session';
const listeners = new Set<AuthListener>();

function readSession(): AuthSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as AuthSession) : null;
  } catch {
    return null;
  }
}

function writeSession(session: AuthSession | null) {
  if (typeof window === 'undefined') return;
  if (session) {
    window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } else {
    window.localStorage.removeItem(SESSION_KEY);
  }
}

function emit(event: 'SIGNED_IN' | 'SIGNED_OUT' | 'TOKEN_REFRESHED', session: AuthSession | null) {
  for (const listener of listeners) listener(event, session);
}

export const supabase = {
  auth: {
    async signInWithPassword(credentials: { username?: string; password: string }): Promise<{ data: { session: AuthSession | null }; error: AuthError | null }> {
      const username = String(credentials.username || '').trim();
      const password = String(credentials.password || '');
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { data: { session: null }, error: { message: json.error || '登录失败' } };
      }
      const session = json.session as AuthSession;
      writeSession(session);
      emit('SIGNED_IN', session);
      return { data: { session }, error: null };
    },

    async getSession(): Promise<{ data: { session: AuthSession | null }; error: AuthError | null }> {
      const session = readSession();
      if (!session?.access_token) return { data: { session: null }, error: null };

      const res = await fetch('/api/auth/me', {
        headers: { authorization: `Bearer ${session.access_token}` },
      });
      if (!res.ok) {
        writeSession(null);
        emit('SIGNED_OUT', null);
        return { data: { session: null }, error: null };
      }
      return { data: { session }, error: null };
    },

    async signOut(): Promise<{ error: AuthError | null }> {
      writeSession(null);
      emit('SIGNED_OUT', null);
      return { error: null };
    },

    onAuthStateChange(callback: AuthListener) {
      listeners.add(callback);
      return {
        data: {
          subscription: {
            unsubscribe() {
              listeners.delete(callback);
            },
          },
        },
      };
    },
  },
};
