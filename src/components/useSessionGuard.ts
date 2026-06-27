'use client';

import { useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabaseClient';

export function useSessionGuard() {
  const router = useRouter();

  const [ready, setReady] = useState(false);
  const [token, setToken] = useState('');
  const [profile, setProfile] = useState<any>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let mounted = true;

    async function load() {
      try {
        setReady(false);
        setError('');

        // 1. 读取当前登录状态
        const { data, error: sessionError } = await supabase.auth.getSession();

        if (sessionError) {
          throw new Error(`读取登录状态失败：${sessionError.message}`);
        }

        const session = data.session;
        const accessToken = session?.access_token;
        const user = session?.user;

        // 2. 没有登录，返回登录页
        if (!accessToken || !user?.id) {
          router.replace('/login');
          return;
        }

        if (!mounted) return;

        setToken(accessToken);

        // 3. 从本地鉴权 API 读取当前用户资料
        const meRes = await fetch('/api/auth/me', {
          headers: { authorization: `Bearer ${accessToken}` },
        });
        const meJson = await meRes.json().catch(() => ({}));

        if (!meRes.ok) {
          throw new Error(meJson.error || '读取当前账号资料失败。');
        }

        const profileData = meJson.profile;

        if (!profileData) {
          throw new Error(`profiles 表里没有当前登录账号：${user.username}`);
        }

        if (profileData.status !== 'active') {
          throw new Error(`账号状态不是 active，当前状态：${profileData.status}`);
        }

        if (!mounted) return;

        setProfile(profileData);
        setReady(true);
      } catch (err: any) {
        if (!mounted) return;

        setError(err?.message || String(err));
        setReady(true);
      }
    }

    load();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return;
      const next = session?.access_token;
      if (next) setToken(next);
    });

    return () => {
      mounted = false;
      subscription?.unsubscribe();
    };
  }, [router]);

  // 主动获取最新 token：在批量 / 长耗时操作开始前调用，
  // getSession() 会在 token 接近过期时自动刷新，确保拿到的是有效 token。
  const getFreshToken = useCallback(async (): Promise<string> => {
    try {
      const { data } = await supabase.auth.getSession();
      const next = data.session?.access_token || '';
      if (next) setToken(next);
      return next;
    } catch {
      return '';
    }
  }, []);

  return {
    ready,
    token,
    profile,
    error,
    getFreshToken,
  };
}
