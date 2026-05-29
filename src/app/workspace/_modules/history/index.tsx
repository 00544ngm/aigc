/**
 * 历史记录面板组件
 *
 * 用于历史记录 tab 的左侧面板，展示提示词历史 + 图片历史，并提供「填入使用」「放回画布」操作。
 */

import React from 'react';
import type { HistoryItem, CrossBorderPlanHistory } from '../../_shared/types';
import { historyStyles } from '../../_shared/styles';
import { actionName, formatTime, getHistoryText } from '../../_shared/utils';

export const HistoryPanel = React.memo(function HistoryPanel({
  loading,
  promptHistory,
  imageHistory,
  planHistory,
  onRefresh,
  onUsePrompt,
  onPutImages,
  onViewPlan,
}: {
  loading: boolean;
  promptHistory: HistoryItem[];
  imageHistory: HistoryItem[];
  planHistory: CrossBorderPlanHistory[];
  onRefresh: () => void;
  onUsePrompt: (item: HistoryItem) => void;
  onPutImages: (item: HistoryItem) => void;
  onViewPlan: (batch: CrossBorderPlanHistory) => void;
}) {
  return (
    <section style={historyStyles.wrap}>
      <div style={historyStyles.head}>
        <div>
          <div style={historyStyles.title}>历史记录</div>
          <div style={historyStyles.desc}>提示词可一键复用，图片记录可重新放入画布。</div>
        </div>
        <button style={historyStyles.refreshBtn} onClick={onRefresh}>
          {loading ? '读取中...' : '刷新'}
        </button>
      </div>

      <div style={historyStyles.block}>
        <div style={historyStyles.blockTitle}>历史方案</div>
        {planHistory.length ? (
          planHistory.slice(0, 12).map((batch) => {
            const cover = batch.plans.find((p) => p.resultImages?.length)?.resultImages?.[0]?.url || '';
            const doneCount = batch.plans.filter((p) => p.status === 'done').length;
            return (
              <div key={batch.id} style={historyStyles.item}>
                <div style={historyStyles.meta}>
                  {formatTime(new Date(batch.createdAt).toISOString())} · {batch.plans.length} 个方案 · 已出图 {doneCount}
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '6px 0' }}>
                  {cover ? (
                    <img src={cover} alt="方案结果" style={{ width: 44, height: 44, objectFit: 'cover', borderRadius: 8, border: '1px solid rgba(255,255,255,0.1)' }} />
                  ) : null}
                  <div style={historyStyles.text}>
                    {batch.plans[0]?.promptDraft?.slice(0, 60) || batch.plans[0]?.prompt?.slice(0, 60) || '方案'}
                  </div>
                </div>
                <button style={historyStyles.useBtn} onClick={() => onViewPlan(batch)}>
                  查看方案
                </button>
              </div>
            );
          })
        ) : (
          <div style={historyStyles.empty}>暂无历史方案。在「模仿套图」生成方案后会出现在这里。</div>
        )}
      </div>

      <div style={historyStyles.block}>
        <div style={historyStyles.blockTitle}>提示词历史记录</div>
        {promptHistory.length ? (
          promptHistory.slice(0, 12).map((item) => (
            <div key={item.id} style={historyStyles.item}>
              <div style={historyStyles.meta}>
                {formatTime(item.created_at)} · {actionName(item.action)} · {item.model}
              </div>
              <div style={historyStyles.text}>{getHistoryText(item)}</div>
              <button style={historyStyles.useBtn} onClick={() => onUsePrompt(item)}>
                填入使用
              </button>
            </div>
          ))
        ) : (
          <div style={historyStyles.empty}>暂无提示词历史。反推或生图后会出现在这里。</div>
        )}
      </div>

      <div style={historyStyles.block}>
        <div style={historyStyles.blockTitle}>图片历史记录</div>
        {imageHistory.length ? (
          imageHistory.slice(0, 12).map((item) => (
            <div key={item.id} style={historyStyles.item}>
              <div style={historyStyles.meta}>
                {formatTime(item.created_at)} · {actionName(item.action)} · {item.image_count || 0} 张
              </div>
              <div style={historyStyles.text}>{getHistoryText(item) || '图片历史已关闭，请以本地下载文件为准。'}</div>
              <button style={historyStyles.useBtn} onClick={() => onPutImages(item)}>
                放回画布
              </button>
            </div>
          ))
        ) : (
          <div style={historyStyles.empty}>暂无图片生成历史。</div>
        )}
      </div>
    </section>
  );
});
