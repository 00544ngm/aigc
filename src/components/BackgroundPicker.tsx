'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { ImagePlus, RotateCcw } from 'lucide-react';

const STORAGE_KEY = 'sanhe-ui-background';
const MAX_BYTES = 2.5 * 1024 * 1024;

function applyBackground(dataUrl: string | null) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;

  if (dataUrl) {
    root.style.setProperty('--sanhe-bg-image', `url("${dataUrl}")`);
    root.classList.add('sanhe-has-custom-bg');
  } else {
    root.style.removeProperty('--sanhe-bg-image');
    root.classList.remove('sanhe-has-custom-bg');
  }
}

export function BackgroundRuntime() {
  const pathname = usePathname();

  useEffect(() => {
    if (pathname === '/login') {
      applyBackground(null);
      return;
    }

    try {
      applyBackground(localStorage.getItem(STORAGE_KEY));
    } catch {
      applyBackground(null);
    }
  }, [pathname]);

  return null;
}

export function BackgroundPicker({ compact = false }: { compact?: boolean }) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [message, setMessage] = useState('');

  async function handleFile(file?: File) {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setMessage('请选择图片文件');
      return;
    }
    if (file.size > MAX_BYTES) {
      setMessage('图片请控制在 2.5MB 内');
      return;
    }

    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

    try {
      localStorage.setItem(STORAGE_KEY, dataUrl);
      applyBackground(dataUrl);
      setMessage('背景已应用');
    } catch {
      setMessage('浏览器存储空间不足');
    }
  }

  function resetBackground() {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore local storage failures.
    }
    applyBackground(null);
    setMessage('已恢复默认背景');
  }

  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        style={{ display: 'none' }}
        onChange={(event) => {
          handleFile(event.target.files?.[0]);
          event.currentTarget.value = '';
        }}
      />
      <button
        type="button"
        className={compact ? 'btn secondary tiny' : 'btn secondary small'}
        onClick={() => inputRef.current?.click()}
        title="上传一张本地图片作为界面背景"
      >
        <ImagePlus size={15} />
        背景
      </button>
      <button
        type="button"
        className={compact ? 'btn ghost tiny' : 'btn ghost small'}
        onClick={resetBackground}
        title="恢复默认背景"
      >
        <RotateCcw size={14} />
      </button>
      {message ? (
        <span style={{ color: '#a7f3d0', fontSize: 12, whiteSpace: 'nowrap' }}>{message}</span>
      ) : null}
    </span>
  );
}
