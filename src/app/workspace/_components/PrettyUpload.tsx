/**
 * 漂亮的文件上传卡片
 *
 * 通用上传 UI，所有需要上传图片的地方都用这个组件。
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Hexagon, Cloud, Plus, Trash2 } from 'lucide-react';
import { uploadBoxStyles } from '../_shared/styles';

export function PrettyUpload({
  title,
  hint,
  multiple = false,
  accept = 'image/*',
  onChange,
  onClear,
  children,
}: {
  title: string;
  hint?: string;
  multiple?: boolean;
  accept?: string;
  onChange: React.ChangeEventHandler<HTMLInputElement>;
  onClear?: () => void;
  children?: React.ReactNode;
}) {
  return (
    <div className="sanhe-upload-card" style={uploadBoxStyles.wrap}>
      <div style={uploadBoxStyles.header}>
        <div style={uploadBoxStyles.icon}><Hexagon size={18}/></div>

        <div style={{ minWidth: 0 }}>
          <div style={uploadBoxStyles.title}>{title}</div>
          <div style={uploadBoxStyles.hint}>{hint || '支持 PNG / JPG / WEBP 图片上传'}</div>
        </div>
      </div>

      <div style={uploadBoxStyles.actionRow}>
        <label className="sanhe-upload-pick" style={uploadBoxStyles.pickArea}>
          <input type="file" accept={accept} multiple={multiple} onChange={onChange} style={{ display: 'none' }} />

          <span style={uploadBoxStyles.pickIcon}><Cloud size={16}/></span>

          <span style={uploadBoxStyles.pickBtn}><Plus size={14}/> 选择图片</span>

          <span style={uploadBoxStyles.pickText}>{multiple ? '可一次选择多张图片，或拖拽到此处' : '点击上传图片'}</span>
        </label>

        {onClear ? (
          <button
            type="button"
            className="btn secondary small"
            onClick={onClear}
            title="一键清除图片"
            aria-label="一键清除图片"
            style={uploadBoxStyles.clearButton}
          >
            <Trash2 size={15} />
            一键清除图片
          </button>
        ) : null}
      </div>

      {/* 已上传缩略图渲染在卡片内部，和对应上传区绑定，不再散落到下方 */}
      {children ? <div style={{ marginTop: 10 }}>{children}</div> : null}
    </div>
  );
}

/**
 * 防抖 Textarea：本地立即显示输入内容（保证打字流畅），
 * 仅在用户停止输入 180ms 后才同步到父组件 state，避免长 prompt 输入时
 * 每次击键都触发整个 WorkspacePage 的全量 re-render。
 */
export const DebouncedTextarea = React.memo(function DebouncedTextarea({
  value: externalValue,
  onChange,
  placeholder,
  className = 'textarea',
  style,
  delay = 180,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
  style?: React.CSSProperties;
  delay?: number;
}) {
  const [local, setLocal] = useState(externalValue);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 外部值变化时同步到本地（如切换 tab、复用历史指令）
  useEffect(() => {
    setLocal(externalValue);
  }, [externalValue]);

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      const v = e.target.value;
      setLocal(v); // 立即更新本地显示
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => onChange(v), delay);
    },
    [onChange, delay]
  );

  // 组件卸载时清理计时器
  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  return (
    <textarea
      className={className}
      style={style}
      value={local}
      onChange={handleChange}
      placeholder={placeholder}
    />
  );
});
