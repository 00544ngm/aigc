/**
 * 漂亮的文件上传卡片
 *
 * 通用上传 UI，所有需要上传图片的地方都用这个组件。
 */

import type React from 'react';
import { Hexagon, Cloud, Plus } from 'lucide-react';
import { uploadBoxStyles } from '../_shared/styles';

export function PrettyUpload({
  title,
  hint,
  multiple = false,
  accept = 'image/*',
  onChange,
  children,
}: {
  title: string;
  hint?: string;
  multiple?: boolean;
  accept?: string;
  onChange: React.ChangeEventHandler<HTMLInputElement>;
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

      <label className="sanhe-upload-pick" style={uploadBoxStyles.pickArea}>
        <input type="file" accept={accept} multiple={multiple} onChange={onChange} style={{ display: 'none' }} />

        <span style={uploadBoxStyles.pickIcon}><Cloud size={16}/></span>

        <span style={uploadBoxStyles.pickBtn}><Plus size={14}/> 选择图片</span>

        <span style={uploadBoxStyles.pickText}>{multiple ? '可一次选择多张图片，或拖拽到此处' : '点击上传图片'}</span>
      </label>

      {/* 已上传缩略图渲染在卡片内部，和对应上传区绑定，不再散落到下方 */}
      {children ? <div style={{ marginTop: 10 }}>{children}</div> : null}
    </div>
  );
}
