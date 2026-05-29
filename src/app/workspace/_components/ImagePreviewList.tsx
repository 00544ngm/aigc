/**
 * 已上传图片预览列表（缩略图网格 + 点击放大查看）
 *
 * - 缩略图横向网格紧凑排列，省空间、更美观
 * - 鼠标移到缩略图右上角有 ✕ 移除
 * - 点击缩略图弹出 lightbox 查看大图，点任意处关闭
 *
 * 关键：lightbox 用 Portal 渲染到 document.body，避免被左侧面板（aside）的
 * 层叠上下文限制而跑到画布背面。
 *
 * 所有上传图位置（图生图/批量/局部修改/跨境）共用此组件，统一风格。
 */

import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { RefImage } from '../_shared/types';
import { previewStyles } from '../_shared/styles';

export function ImagePreviewList({ images, onRemove }: { images: RefImage[]; onRemove: (index: number) => void }) {
  const [lightbox, setLightbox] = useState<string | null>(null);

  if (!images.length) return null;

  return (
    <>
      <div style={previewStyles.gridHead}>
        <span>已上传 {images.length} 张（点击可放大查看）</span>
      </div>
      <div style={previewStyles.grid}>
        {images.map((item, index) => (
          <div key={`${item.name}-${index}`} style={previewStyles.thumbBox} title={item.name}>
            <img
              src={item.base64}
              alt={item.name}
              style={previewStyles.thumbImg}
              onClick={() => setLightbox(item.base64)}
            />
            <button
              type="button"
              style={previewStyles.thumbRemove}
              title="移除"
              onClick={(e) => {
                e.stopPropagation();
                onRemove(index);
              }}
            >
              ✕
            </button>
          </div>
        ))}
      </div>

      {lightbox && typeof document !== 'undefined'
        ? createPortal(
            <div style={previewStyles.lightboxBackdrop} onClick={() => setLightbox(null)}>
              <img src={lightbox} alt="预览大图" style={previewStyles.lightboxImg} onClick={(e) => e.stopPropagation()} />
            </div>,
            document.body
          )
        : null}
    </>
  );
}
