/**
 * 批量定向 Tab
 *
 * 多个图位，每个图位有独立名称、参考图、prompt。可勾选/全选/批量生图。
 */

import React from 'react';
import type { BatchSlot } from '../../_shared/types';
import { batchUiStyles, previewStyles } from '../../_shared/styles';
import { PrettyUpload, DebouncedTextarea } from '../../_components/PrettyUpload';

export const BatchTab = React.memo(function BatchTab({
  batchSlots,
  setBatchSlots,
  selectedBatchIndexes,
  toggleBatchSelection,
  selectAllBatch,
  clearBatchSelection,
  generateSelectedBatch,
  fileToBase64,
}: {
  batchSlots: BatchSlot[];
  setBatchSlots: React.Dispatch<React.SetStateAction<BatchSlot[]>>;
  selectedBatchIndexes: number[];
  toggleBatchSelection: (index: number) => void;
  selectAllBatch: () => void;
  clearBatchSelection: () => void;
  generateSelectedBatch: (indexes?: number[]) => Promise<void>;
  fileToBase64: (file: File) => Promise<string>;
}) {
  return (
    <section className="grid" style={{ marginTop: 16 }}>
      <div style={batchUiStyles.headerBar}>
        <div>
          <div style={batchUiStyles.headerTitle}>批量图位选择</div>
          <div style={batchUiStyles.headerDesc}>可勾选单个图位生成，也可一键生成选中图位或全部已填写图位。</div>
        </div>

        <div style={batchUiStyles.headerActions}>
          <button className="btn secondary" style={batchUiStyles.smallBtn} onClick={selectAllBatch}>
            全选
          </button>
          <button className="btn secondary" style={batchUiStyles.smallBtn} onClick={clearBatchSelection}>
            清空
          </button>
          <button className="btn" style={batchUiStyles.smallBtn} onClick={() => generateSelectedBatch()}>
            生成选中
          </button>
        </div>
      </div>

      {batchSlots.map((slot, index) => {
        const active = selectedBatchIndexes.includes(index);

        return (
          <div
            className="card"
            key={index}
            style={{
              padding: 12,
              border: active ? '1px solid rgba(249,115,22,0.48)' : '1px solid rgba(255,255,255,0.08)',
            }}
          >
            <div style={batchUiStyles.cardTop}>
              <label style={batchUiStyles.checkWrap}>
                <input type="checkbox" checked={active} onChange={() => toggleBatchSelection(index)} />
                <span>生成此图位</span>
              </label>

              <button className="btn secondary" style={batchUiStyles.smallBtn} onClick={() => generateSelectedBatch([index])}>
                仅生成这张
              </button>
            </div>

            <input
              className="input"
              value={slot.name}
              onChange={(e) =>
                setBatchSlots((items) =>
                  items.map((item, i) => (i === index ? { ...item, name: e.target.value } : item))
                )
              }
            />

            <div style={{ height: 10 }} />

            <PrettyUpload
              title={`${slot.name} 参考图`}
              hint="每个槽位可上传一张对应参考图"
              onClear={
                slot.base64
                  ? () =>
                      setBatchSlots((items) =>
                        items.map((item, i) => (i === index ? { ...item, fileName: '', base64: '' } : item))
                      )
                  : undefined
              }
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;

                const base64 = await fileToBase64(file);

                setBatchSlots((items) =>
                  items.map((item, i) =>
                    i === index
                      ? {
                          ...item,
                          fileName: file.name,
                          base64,
                        }
                      : item
                  )
                );

                e.currentTarget.value = '';
              }}
            />

            {slot.base64 ? (
              <div style={previewStyles.singlePreview}>
                <img src={slot.base64} alt={slot.fileName} style={previewStyles.thumb} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={previewStyles.fileName}>{slot.fileName}</div>
                  <button
                    className="btn secondary"
                    style={{ padding: '5px 8px', marginTop: 6 }}
                    onClick={() =>
                      setBatchSlots((items) =>
                        items.map((item, i) => (i === index ? { ...item, fileName: '', base64: '' } : item))
                      )
                    }
                  >
                    移除
                  </button>
                </div>
              </div>
            ) : null}

            <div style={{ height: 8 }} />

            <DebouncedTextarea
              style={{ minHeight: 90 }}
              value={slot.prompt}
              onChange={(v) =>
                setBatchSlots((items) =>
                  items.map((item, i) => (i === index ? { ...item, prompt: v } : item))
                )
              }
              placeholder={`${slot.name} 对应指令`}
            />
          </div>
        );
      })}

      <div style={batchUiStyles.footerActions}>
        <button className="btn secondary" onClick={() => generateSelectedBatch(batchSlots.map((_, index) => index))}>
          🚀 全部一起生成
        </button>
        <button className="btn" onClick={() => generateSelectedBatch()}>
          ⚡ 批量定向立即生图
        </button>
      </div>
    </section>
  );
});
