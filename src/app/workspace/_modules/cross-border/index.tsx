/**
 * 跨境专区 Tab
 *
 * 上传商品主图/辅助图/模仿套图 → 选模板 → 生成多个套图方案 → 确认后批量出图。
 *
 * UI 优化说明：
 *   - 在「方案数量」「每方案出图张数」下方增加了"总出图数"提示，让员工一眼看清最终会出多少张。
 *   - 模板默认值显示从「默认：1 张」改成「默认：每方案 1 张」，避免理解成"上传几张图就出几张"。
 */

import React from 'react';
import type { CrossBorderTemplate, RefImage } from '../../_shared/types';
import { controlStyles, crossBorderStyles } from '../../_shared/styles';
import { PrettyUpload, DebouncedTextarea } from '../../_components/PrettyUpload';
import { ImagePreviewList } from '../../_components/ImagePreviewList';

export const CrossBorderTab = React.memo(function CrossBorderTab({
  crossBorderTemplates,
  crossBorderTemplateId,
  applyCrossBorderTemplate,
  selectedCrossBorderTemplate,

  crossBorderMainRefs,
  setCrossBorderMainRefs,
  removeCrossBorderMainRef,
  clearCrossBorderMainRefs,

  crossBorderAssistRefs,
  setCrossBorderAssistRefs,
  removeCrossBorderAssistRef,
  clearCrossBorderAssistRefs,

  crossBorderMockRefs,
  setCrossBorderMockRefs,
  removeCrossBorderMockRef,
  clearCrossBorderMockRefs,

  crossBorderProductInfo,
  setCrossBorderProductInfo,

  crossBorderExtra,
  setCrossBorderExtra,

  crossBorderNegativePrompt,
  setCrossBorderNegativePrompt,

  crossBorderPromptModel,
  setCrossBorderPromptModel,
  visionModels,
  imageModels,
  crossBorderImageModel,
  setCrossBorderImageModel,
  onRefreshModels,
  visionKeySourceLabel,

  crossBorderImageRatio,
  setCrossBorderImageRatio,
  crossBorderImageSize,
  setCrossBorderImageSize,

  crossBorderPlanCount,
  setCrossBorderPlanCount,
  crossBorderImageCount,
  setCrossBorderImageCount,

  crossBorderDesignRunning,
  onStartDesign,

  crossBorderPlansCount,
  onOpenPlanModal,

  addFiles,
}: {
  crossBorderTemplates: CrossBorderTemplate[];
  crossBorderTemplateId: string;
  applyCrossBorderTemplate: (id: string) => void;
  selectedCrossBorderTemplate: CrossBorderTemplate | undefined;

  crossBorderMainRefs: RefImage[];
  setCrossBorderMainRefs: React.Dispatch<React.SetStateAction<RefImage[]>>;
  removeCrossBorderMainRef: (index: number) => void;
  clearCrossBorderMainRefs: () => void;

  crossBorderAssistRefs: RefImage[];
  setCrossBorderAssistRefs: React.Dispatch<React.SetStateAction<RefImage[]>>;
  removeCrossBorderAssistRef: (index: number) => void;
  clearCrossBorderAssistRefs: () => void;

  crossBorderMockRefs: RefImage[];
  setCrossBorderMockRefs: React.Dispatch<React.SetStateAction<RefImage[]>>;
  removeCrossBorderMockRef: (index: number) => void;
  clearCrossBorderMockRefs: () => void;

  crossBorderProductInfo: string;
  setCrossBorderProductInfo: (v: string) => void;

  crossBorderExtra: string;
  setCrossBorderExtra: (v: string) => void;

  crossBorderNegativePrompt: string;
  setCrossBorderNegativePrompt: (v: string) => void;

  crossBorderPromptModel: string;
  setCrossBorderPromptModel: (v: string) => void;
  visionModels: string[];
  imageModels: string[];
  crossBorderImageModel: string;
  setCrossBorderImageModel: (v: string) => void;
  onRefreshModels: () => void;
  visionKeySourceLabel: string;

  crossBorderImageRatio: string;
  setCrossBorderImageRatio: (v: string) => void;
  crossBorderImageSize: string;
  setCrossBorderImageSize: (v: string) => void;

  crossBorderPlanCount: number;
  setCrossBorderPlanCount: (n: number) => void;
  crossBorderImageCount: number;
  setCrossBorderImageCount: (n: number) => void;

  crossBorderDesignRunning: boolean;
  onStartDesign: () => void;

  crossBorderPlansCount: number;
  onOpenPlanModal: () => void;

  addFiles: (
    e: React.ChangeEvent<HTMLInputElement>,
    setter: React.Dispatch<React.SetStateAction<RefImage[]>>,
    current: RefImage[]
  ) => Promise<void>;
}) {
  // 有模仿套图（竞品图）时，方案数 = 模仿套图张数；没传时才用手选的方案数量
  const hasMockRefs = crossBorderMockRefs.length > 0;
  const effectivePlanCount = hasMockRefs ? crossBorderMockRefs.length : Math.max(1, Number(crossBorderPlanCount) || 1);
  // 总出图数 = 有效方案数 × 每方案张数
  const totalImageCount = effectivePlanCount * Math.max(1, Number(crossBorderImageCount) || 1);

  return (
    <section className="grid" style={{ marginTop: 16 }}>
      <div style={crossBorderStyles.notice}>
        套图流程：上传商品主参考图、辅助参考图和模仿套图，系统先生成方案指令，确认后再开始出图。
        <br />
        提示：<strong>模仿套图 = 要模仿的竞品图</strong>，传几张就生成几个方案，每个方案模仿对应的那张竞品图（产品主体仍用你的商品主图）。
      </div>

      <label className="label">选择后台模板</label>
      <select
        className="select sanhe-tech-select"
        value={crossBorderTemplateId}
        onChange={(e) => applyCrossBorderTemplate(e.target.value)}
      >
        {crossBorderTemplates.map((template) => (
          <option key={template.id} value={template.id}>
            {template.name}
          </option>
        ))}
      </select>

      {selectedCrossBorderTemplate ? (
        <div style={crossBorderStyles.templateMeta}>
          默认：每方案 {selectedCrossBorderTemplate.default_image_count} 张 ｜ {selectedCrossBorderTemplate.default_image_ratio} ｜{' '}
          {selectedCrossBorderTemplate.default_image_size}
        </div>
      ) : null}

      <PrettyUpload
        title="商品主参考图"
        hint="产品主体以这里为准，建议 1-3 张"
        multiple
        onClear={crossBorderMainRefs.length ? clearCrossBorderMainRefs : undefined}
        onChange={(e) => addFiles(e, setCrossBorderMainRefs, crossBorderMainRefs)}
      >
        <ImagePreviewList images={crossBorderMainRefs} onRemove={removeCrossBorderMainRef} />
      </PrettyUpload>

      <PrettyUpload
        title="商品辅助参考图"
        hint="细节、配件、颜色、材质等辅助图，建议 2-5 张"
        multiple
        onClear={crossBorderAssistRefs.length ? clearCrossBorderAssistRefs : undefined}
        onChange={(e) => addFiles(e, setCrossBorderAssistRefs, crossBorderAssistRefs)}
      >
        <ImagePreviewList images={crossBorderAssistRefs} onRemove={removeCrossBorderAssistRef} />
      </PrettyUpload>

      <PrettyUpload
        title="模仿套图"
        hint="上传想模仿的整套详情图、场景图或竞品图，最多 10 张更清晰"
        multiple
        onClear={crossBorderMockRefs.length ? clearCrossBorderMockRefs : undefined}
        onChange={(e) => addFiles(e, setCrossBorderMockRefs, crossBorderMockRefs)}
      >
        <ImagePreviewList images={crossBorderMockRefs} onRemove={removeCrossBorderMockRef} />
      </PrettyUpload>

      <label className="label">商品基础信息</label>
      <DebouncedTextarea
        style={{ minHeight: 88 }}
        value={crossBorderProductInfo}
        onChange={setCrossBorderProductInfo}
        placeholder="商品名称、尺寸、颜色、品牌名、核心卖点等。可以不填，系统会优先看图。"
      />

      <label className="label">新图画面描述 / 额外要求</label>
      <DebouncedTextarea
        style={{ minHeight: 90 }}
        value={crossBorderExtra}
        onChange={setCrossBorderExtra}
        placeholder="例如：生成 Amazon 主图，白底，产品居中，占画面 85%，质感高级，不要文字。"
      />

      <label className="label">负向提示词</label>
      <DebouncedTextarea
        style={{ minHeight: 86 }}
        value={crossBorderNegativePrompt}
        onChange={setCrossBorderNegativePrompt}
        placeholder="禁止出现水印、文字乱码、人脸、改变产品结构等"
      />

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <label className="label" style={{ margin: 0 }}>识图模型（用于生成方案指令）</label>
        <button type="button" className="btn ghost small" onClick={onRefreshModels}>
          🔄 刷新模型
        </button>
      </div>
      <select
        className="select sanhe-tech-select"
        value={crossBorderPromptModel}
        onChange={(e) => setCrossBorderPromptModel(e.target.value)}
      >
        {visionModels.map((item) => (
          <option key={item} value={item}>
            {item}
          </option>
        ))}
      </select>

      <label className="label" style={{ margin: '10px 0 0' }}>出图模型（用于实际生成图片）</label>
      <select
        className="select sanhe-tech-select"
        value={crossBorderImageModel}
        onChange={(e) => setCrossBorderImageModel(e.target.value)}
      >
        {imageModels.map((item) => (
          <option key={item} value={item}>
            {item}
          </option>
        ))}
      </select>

      {/* 跨境板块当前对接信息：生指令 + 出图 各自的来源 */}
      <div
        style={{
          padding: '8px 10px',
          borderRadius: 10,
          background: 'rgba(37,99,235,0.10)',
          border: '1px solid rgba(96,165,250,0.18)',
          color: '#bfdbfe',
          fontSize: 12,
          lineHeight: 1.7,
        }}
      >
        <div>
          生指令对接：<strong style={{ color: '#fed7aa' }}>{crossBorderPromptModel}</strong>
        </div>
        <div>
          出图对接：<strong style={{ color: '#fed7aa' }}>{crossBorderImageModel}</strong>
        </div>
        <div>
          Key 来源：<strong style={{ color: '#fed7aa' }}>{visionKeySourceLabel}</strong>
        </div>
      </div>

      <div style={controlStyles.duoGrid}>
        <div>
          <label className="label">图片比例</label>
          <select className="select sanhe-tech-select" value={crossBorderImageRatio} onChange={(e) => setCrossBorderImageRatio(e.target.value)}>
            <option value="1:1">1:1 正方形</option>
            <option value="3:4">3:4 纵向</option>
            <option value="4:3">4:3 横向</option>
            <option value="9:16">9:16 竖屏</option>
            <option value="16:9">16:9 横屏</option>
          </select>
        </div>

        <div>
          <label className="label">图片清晰度</label>
          <select className="select sanhe-tech-select" value={crossBorderImageSize} onChange={(e) => setCrossBorderImageSize(e.target.value)}>
            <option value="1024x1024">1K（1024px）</option>
            <option value="1536x1536">1.5K（1536px）</option>
            <option value="2048x2048">2K（2048px）</option>
          </select>
        </div>
      </div>

      <div style={controlStyles.duoGrid}>
        <div>
          <label className="label">方案数量{hasMockRefs ? '（按模仿套图自动）' : ''}</label>
          <select
            className="select sanhe-tech-select"
            value={hasMockRefs ? crossBorderMockRefs.length : crossBorderPlanCount}
            disabled={hasMockRefs}
            onChange={(e) => setCrossBorderPlanCount(Number(e.target.value))}
          >
            {hasMockRefs ? (
              <option value={crossBorderMockRefs.length}>{crossBorderMockRefs.length} 个方案（=模仿套图张数）</option>
            ) : (
              [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                <option key={n} value={n}>
                  {n} 个方案
                </option>
              ))
            )}
          </select>
        </div>

        <div>
          <label className="label">每个方案出图张数</label>
          <select className="select sanhe-tech-select" value={crossBorderImageCount} onChange={(e) => setCrossBorderImageCount(Number(e.target.value))}>
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
              <option key={n} value={n}>
                {n} 张
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* 总出图数提示，员工一眼能算清 */}
      <div style={controlStyles.outputHint}>
        {hasMockRefs
          ? `已上传 ${crossBorderMockRefs.length} 张模仿套图 → 生成 ${effectivePlanCount} 个方案`
          : '未上传模仿套图，将按手选方案数生成'}
        {' ｜ '}总出图数 = {effectivePlanCount} 个方案 × 每方案 {crossBorderImageCount} 张 = <strong>{totalImageCount}</strong> 张
      </div>

      <button className="btn" onClick={onStartDesign} disabled={!crossBorderTemplates.length || crossBorderDesignRunning}>
        {crossBorderDesignRunning ? '⏳ 正在生成方案...' : `🚀 开始设计（${effectivePlanCount} 个方案）`}
      </button>

      {crossBorderPlansCount > 0 ? (
        <div style={crossBorderStyles.planSummary}>
          已生成 {crossBorderPlansCount} 个方案。请打开方案检查指令，符合要求后再开始出图。
          <button className="btn secondary small" onClick={onOpenPlanModal}>
            打开方案
          </button>
        </div>
      ) : null}

      <button className="btn secondary" onClick={onOpenPlanModal} disabled={!crossBorderPlansCount}>
        👁️ 查看方案
      </button>
    </section>
  );
});
