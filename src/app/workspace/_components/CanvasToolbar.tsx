/**
 * 画布顶部工具栏
 *
 * 包含状态显示、批量下载、缩放、导入、保存、清空等操作。
 */

import React from 'react';
import { CheckCheck, X, Package, ZoomIn, ZoomOut, RotateCcw, Upload, Save, Trash2 } from 'lucide-react';
import { canvasStyles } from '../_shared/styles';

export const CanvasToolbar = React.memo(function CanvasToolbar({
  status,
  zoom,
  count,
  selectedCount,
  failedRetryableCount,
  retryingFailedImages,
  onZoomIn,
  onZoomOut,
  onReset,
  onImport,
  onSave,
  onClear,
  onSelectAll,
  onClearSelection,
  onBatchDownload,
  onRetryFailed,
}: {
  status: string;
  zoom: number;
  count: number;
  selectedCount: number;
  failedRetryableCount: number;
  retryingFailedImages: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onReset: () => void;
  onImport: () => void;
  onSave: () => void;
  onClear: () => void;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onBatchDownload: () => void;
  onRetryFailed: () => void;
}) {
  return (
    <div style={canvasStyles.toolbar}>
      <div style={canvasStyles.toolbarLeft}>
        <strong>画布 · 三合跨境内部专用版</strong>
        <span style={canvasStyles.toolbarStatus}> {status}</span>
        <span style={canvasStyles.toolbarStatus}> ｜ 当前 {count} 张</span>
        {selectedCount > 0 ? (
          <span style={canvasStyles.toolbarStatus}> ｜ 已选 {selectedCount} 张</span>
        ) : null}
      </div>

      <div style={canvasStyles.toolbarActions}>
        <button className="btn secondary small" onClick={onSelectAll}>
          <CheckCheck size={14}/> 全选图片
        </button>
        <button className="btn secondary small" onClick={onClearSelection} disabled={selectedCount === 0}>
          <X size={14}/> 取消选择
        </button>
        <button className="btn small" onClick={onBatchDownload} disabled={selectedCount === 0}>
          <Package size={14}/> 批量下载 ({selectedCount})
        </button>
        <button
          className="btn secondary small"
          onClick={onRetryFailed}
          disabled={failedRetryableCount === 0 || retryingFailedImages}
        >
          <RotateCcw size={14}/> {retryingFailedImages ? '重试中…' : `重试失败图 (${failedRetryableCount})`}
        </button>
        <span style={{ width: 1, height: 22, background: 'rgba(255,255,255,0.10)', margin: '0 4px' }} />
        <button className="btn ghost tiny" onClick={onZoomIn}>
          <ZoomIn size={14}/> 放大
        </button>
        <button className="btn ghost tiny" onClick={onZoomOut}>
          <ZoomOut size={14}/> 缩小
        </button>
        <button className="btn ghost tiny" onClick={onReset}>
          <RotateCcw size={14}/> 重置
        </button>
        <span style={canvasStyles.zoomText}>{Math.round(zoom * 100)}%</span>
        <button className="btn ghost tiny" onClick={onImport}>
          <Upload size={14}/> 导入
        </button>
        <button className="btn ghost tiny" onClick={onSave}>
          <Save size={14}/> 保存
        </button>
        <button className="btn danger tiny" onClick={onClear}>
          <Trash2 size={14}/> 清空
        </button>
      </div>
    </div>
  );
});
