/**
 * 模仿方案弹窗
 *
 * 在模仿套图板块点「打开方案」后弹出。每个方案一行，可编辑方案指令、指定竞品参考图、查看状态、单独触发出图。
 */

import { previewStyles } from '../_shared/styles';
import type { CrossBorderPlan, RefImage } from '../_shared/types';
import { crossBorderModalStyles } from '../_shared/styles';

// 读取上传文件为 base64 DataURL
function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function CrossBorderPlanModal({
  plans,
  mainRefs,
  runningMessage,
  showResults = false,
  onClose,
  onPatchPlan,
  onRunPlan,
  onRunAll,
}: {
  plans: CrossBorderPlan[];
  mainRefs: RefImage[];
  runningMessage: string;
  showResults?: boolean;
  onClose: () => void;
  onPatchPlan: (id: string, patch: Partial<CrossBorderPlan>) => void;
  onRunPlan: (id: string) => void;
  onRunAll: () => void;
}) {
  const runnableCount = plans.filter((p) => p.status !== 'running' && (p.promptDraft.trim() || p.prompt.trim())).length;
  const anyRunning = plans.some((p) => p.status === 'running');

  return (
    <div style={crossBorderModalStyles.backdrop}>
      <div style={crossBorderModalStyles.panel}>
        <div style={crossBorderModalStyles.header}>
          <div>
            <div style={crossBorderModalStyles.title}>模仿方案</div>
            <div style={crossBorderModalStyles.subTitle}>检查每条方案指令，确认符合要求后再开始设计。</div>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button
              className="btn small"
              onClick={onRunAll}
              disabled={!runnableCount || anyRunning}
              title={runnableCount ? `把 ${runnableCount} 个方案全部出图` : '暂无可出图的方案'}
            >
              🚀 一键全部出图{runnableCount ? `（${runnableCount}）` : ''}
            </button>
            <button className="btn secondary small" onClick={onClose}>
              关闭
            </button>
          </div>
        </div>

        {runningMessage ? <div style={crossBorderModalStyles.banner}>{runningMessage}</div> : null}

        {/* 商品原图：展示本次用到的商品主图，让你核对产品主体 */}
        {mainRefs.length ? (
          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#f8fafc', marginBottom: 6 }}>商品原图</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {mainRefs.map((ref, i) => (
                <img
                  key={`${ref.name}-${i}`}
                  src={ref.base64}
                  alt={ref.name}
                  title={ref.name}
                  style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 8, border: '1px solid rgba(255,255,255,0.16)' }}
                />
              ))}
            </div>
          </div>
        ) : null}

        {!plans.length ? (
          <div style={crossBorderModalStyles.empty}>正在创建方案，请稍候...</div>
        ) : (
          <div style={crossBorderModalStyles.table}>
            <div style={crossBorderModalStyles.tableHead}>
              <div>序号</div>
              <div>模仿图</div>
              <div>新图画面描述指令</div>
              <div>指定参考图</div>
              <div>状态</div>
              <div>操作</div>
            </div>

            {plans.map((plan, index) => (
              <div key={plan.id} style={crossBorderModalStyles.row}>
                <div style={crossBorderModalStyles.index}>{index + 1}</div>
                <div style={crossBorderModalStyles.refCell}>
                  {plan.referenceImage ? (
                    <img src={plan.referenceImage} alt={plan.referenceName} style={crossBorderModalStyles.refImg} />
                  ) : (
                    <div style={crossBorderModalStyles.noRef}>无模仿图</div>
                  )}
                  <div style={crossBorderModalStyles.refName}>{plan.referenceName}</div>
                </div>
                <div>
                  <textarea
                    className="textarea"
                    style={crossBorderModalStyles.prompt}
                    value={plan.promptDraft}
                    onChange={(e) => onPatchPlan(plan.id, { promptDraft: e.target.value })}
                    placeholder={plan.status === 'error' ? plan.errorText || '方案生成失败' : '方案指令生成中...'}
                  />
                  <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                    <button
                      className="btn secondary small"
                      disabled={!plan.promptDraft.trim()}
                      onClick={() => {
                        try {
                          navigator.clipboard?.writeText(plan.promptDraft || '');
                        } catch {
                          // 某些浏览器/非 https 环境不支持，忽略
                        }
                      }}
                    >
                      📋 复制指令
                    </button>
                  </div>
                  {plan.errorText ? <div style={crossBorderModalStyles.error}>{plan.errorText}</div> : null}
                  {showResults && plan.resultImages.length ? (
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                      {plan.resultImages.slice(0, 4).map((img, imgIndex) => (
                        <img
                          key={`${img.url}-${imgIndex}`}
                          src={img.url}
                          alt={img.label || '生成结果'}
                          style={{ width: 72, height: 72, objectFit: 'cover', borderRadius: 8, border: '1px solid rgba(255,255,255,0.1)' }}
                        />
                      ))}
                    </div>
                  ) : null}
                </div>

                {/* 指定参考图列（选填）：上传竞品图，让该方案模仿目标更明确 */}
                <div>
                  {plan.customReference ? (
                    <div style={previewStyles.thumbBox} title={plan.customReferenceName || '指定参考图'}>
                      <img src={plan.customReference} alt="指定参考图" style={previewStyles.thumbImg} />
                      <button
                        type="button"
                        style={previewStyles.thumbRemove}
                        title="移除指定参考图"
                        onClick={() => onPatchPlan(plan.id, { customReference: '', customReferenceName: '' })}
                      >
                        ✕
                      </button>
                    </div>
                  ) : (
                    <label
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        padding: '6px 8px',
                        borderRadius: 8,
                        border: '1px dashed rgba(249,115,22,0.4)',
                        background: 'rgba(249,115,22,0.06)',
                        color: '#fdba74',
                        fontSize: 11,
                        cursor: 'pointer',
                        textAlign: 'center',
                        lineHeight: 1.3,
                      }}
                      title="选填：上传竞品图，让 AI 模仿目标更明确"
                    >
                      <input
                        type="file"
                        accept="image/*"
                        style={{ display: 'none' }}
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const base64 = await readFileAsDataUrl(file);
                          onPatchPlan(plan.id, { customReference: base64, customReferenceName: file.name });
                        }}
                      />
                      ＋ 指定参考图
                    </label>
                  )}
                </div>

                <div style={crossBorderModalStyles.status}>
                  {plan.status === 'running' ? '设计中...' : plan.status === 'done' ? '已生成' : plan.status === 'error' ? '异常' : '待确认'}
                </div>
                <div style={crossBorderModalStyles.actions}>
                  <button
                    className="btn small"
                    onClick={() => onRunPlan(plan.id)}
                    disabled={plan.status === 'running' || !plan.promptDraft.trim()}
                  >
                    {plan.status === 'running' ? '运行中...' : '开始设计'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
