/**
 * 图片标注弹窗
 *
 * 用于「圈选 + 上传参考图」工作流：
 * - 在画布上加载选中的图片
 * - 提供画笔/圆圈/矩形/箭头/文字工具
 * - 支持撤销
 * - 上传额外参考图、加修改说明
 * - 「保存标注」回填到原图；「带入局部修改」把标注图 + 参考图 + 备注一起送进局部修改 tab
 *
 * 内部包含一个小 ToolButton 子组件。
 */

import { useEffect, useRef, useState } from 'react';
import type { AnnotationState, RefImage } from '../_shared/types';
import { modalStyles } from '../_shared/styles';

function ToolButton({ active, children, onClick }: { active: boolean; children: React.ReactNode; onClick: () => void }) {
  return (
    <button style={active ? modalStyles.toolActive : modalStyles.toolBtn} onClick={onClick}>
      {children}
    </button>
  );
}

export function AnnotationModal({
  annotation,
  token,
  onClose,
  onChange,
  onSaved,
  onUseForEdit,
}: {
  annotation: AnnotationState;
  token?: string | null;
  onClose: () => void;
  onChange: (value: AnnotationState) => void;
  onSaved: (dataUrl: string) => void;
  onUseForEdit: (dataUrl: string, refs: RefImage[], note: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const startRef = useRef({ x: 0, y: 0 });
  const lastRef = useRef({ x: 0, y: 0 });
  const historyRef = useRef<string[]>([]);
  const [modalRefs, setModalRefs] = useState<RefImage[]>([]);
  const [modalNote, setModalNote] = useState('请重点修改圈选或箭头指向的位置，未标注区域尽量保持不变。');
  const imageUrl = annotation.item.annotatedUrl || annotation.item.url;

  useEffect(() => {
    let cancelled = false;
    const canvasEl = canvasRef.current;
    if (!canvasEl) return;

    const ctxEl = canvasEl.getContext('2d');
    if (!ctxEl) return;

    const canvas = canvasEl;
    const ctx = ctxEl;

    // 每次加载新图片时清空撤销历史，避免撤销到上一张图的标注状态
    historyRef.current = [];

    function drawMessage(message: string, color = '#f97316') {
      canvas.width = 760;
      canvas.height = 420;
      ctx.fillStyle = '#202020';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = color;
      ctx.font = '18px sans-serif';
      const lines = message.match(/.{1,34}/g) || [message];
      lines.slice(0, 6).forEach((line, index) => ctx.fillText(line, 36, 70 + index * 32));
    }

    async function resolveImageSource(source: string) {
      if (!source) throw new Error('图片地址为空');
      if (source.startsWith('data:')) return source;

      if (/^https?:\/\//i.test(source)) {
        const res = await fetch('/api/image-to-base64', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ url: source }),
        });

        const json = await res.json().catch(() => null);

        if (!res.ok || !json?.dataUrl) {
          throw new Error(json?.error || `在线图片转本地标注图失败，HTTP ${res.status}`);
        }

        return String(json.dataUrl);
      }

      return source;
    }

    async function loadImage() {
      try {
        drawMessage('正在加载可标注图片，请稍候...', '#93c5fd');

        const src = await resolveImageSource(imageUrl);
        if (cancelled) return;

        const img = new Image();

        img.onload = () => {
          if (cancelled) return;

          const maxW = Math.min(760, Math.max(360, window.innerWidth - 360));
          const maxH = Math.min(470, Math.max(260, window.innerHeight - 330));
          const ratio = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight, 1);
          const w = Math.max(260, Math.round(img.naturalWidth * ratio));
          const h = Math.max(200, Math.round(img.naturalHeight * ratio));

          canvas.width = w;
          canvas.height = h;

          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);

          try {
            historyRef.current = [canvas.toDataURL('image/png')];
          } catch {
            historyRef.current = [];
          }
        };

        img.onerror = () => {
          drawMessage('图片加载失败：请确认已经上传 src/app/api/image-to-base64/route.ts，并重新 build。', '#f97316');
        };

        img.src = src;
      } catch (err: any) {
        drawMessage(`图片加载失败：${err?.message || String(err)}`, '#f97316');
      }
    }

    loadImage();

    return () => {
      cancelled = true;
    };
  }, [imageUrl, token]);

  function getPoint(event: React.MouseEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };

    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    };
  }

  function pushHistory() {
    const canvas = canvasRef.current;
    if (!canvas) return;

    try {
      const dataUrl = canvas.toDataURL('image/png');
      historyRef.current = [...historyRef.current, dataUrl].slice(-20);
    } catch {
      // 远程图片如果跨域不允许导出，会进入这里
    }
  }

  function restoreLastSnapshot() {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    const last = historyRef.current[historyRef.current.length - 1];

    if (!canvas || !ctx || !last) return;

    const img = new Image();
    img.onload = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    };
    img.src = last;
  }

  function drawArrow(ctx: CanvasRenderingContext2D, fromX: number, fromY: number, toX: number, toY: number) {
    const headLength = 18;
    const angle = Math.atan2(toY - fromY, toX - fromX);

    ctx.beginPath();
    ctx.moveTo(fromX, fromY);
    ctx.lineTo(toX, toY);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(toX, toY);
    ctx.lineTo(toX - headLength * Math.cos(angle - Math.PI / 6), toY - headLength * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(toX - headLength * Math.cos(angle + Math.PI / 6), toY - headLength * Math.sin(angle + Math.PI / 6));
    ctx.lineTo(toX, toY);
    ctx.fill();
  }

  function applyStyle(ctx: CanvasRenderingContext2D) {
    ctx.strokeStyle = annotation.color;
    ctx.fillStyle = annotation.color;
    ctx.lineWidth = annotation.lineWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.font = 'bold 24px sans-serif';
  }

  function handleDown(event: React.MouseEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const p = getPoint(event);

    if (annotation.tool === 'text') {
      applyStyle(ctx);
      ctx.fillText(annotation.text || '修改这里', p.x, p.y);
      pushHistory();
      return;
    }

    drawingRef.current = true;
    startRef.current = p;
    lastRef.current = p;

    if (annotation.tool === 'pen') {
      applyStyle(ctx);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
    }
  }

  function handleMove(event: React.MouseEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!drawingRef.current || !canvas || !ctx) return;

    const p = getPoint(event);

    if (annotation.tool === 'pen') {
      applyStyle(ctx);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      lastRef.current = p;
      return;
    }

    restoreLastSnapshot();
    applyStyle(ctx);

    const start = startRef.current;
    const w = p.x - start.x;
    const h = p.y - start.y;

    if (annotation.tool === 'rect') {
      ctx.strokeRect(start.x, start.y, w, h);
    }

    if (annotation.tool === 'circle') {
      ctx.beginPath();
      ctx.ellipse(start.x + w / 2, start.y + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (annotation.tool === 'arrow') {
      drawArrow(ctx, start.x, start.y, p.x, p.y);
    }

    lastRef.current = p;
  }

  function handleUp() {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    pushHistory();
  }

  function undo() {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');

    if (!canvas || !ctx || historyRef.current.length <= 1) return;

    historyRef.current.pop();
    const last = historyRef.current[historyRef.current.length - 1];

    const img = new Image();
    img.onload = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    };
    img.src = last;
  }

  async function handleRefUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;

    const refs = await Promise.all(
      files.map(
        (file) =>
          new Promise<RefImage>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve({ name: file.name, base64: String(reader.result || '') });
            reader.onerror = reject;
            reader.readAsDataURL(file);
          })
      )
    );

    setModalRefs((items) => [...items, ...refs]);
    e.currentTarget.value = '';
  }

  function tryExportCanvas(canvas: HTMLCanvasElement): string | null {
    try {
      // 先尝试导出；如果图片已通过 api/image-to-base64 转码为 data URL，
      // 则不会有跨域问题；若是远程 URL 且无 CORS 头，toDataURL 会抛出 SecurityError
      return canvas.toDataURL('image/png');
    } catch (err: any) {
      // SecurityError: Tainted canvases may not be exported
      if (err?.name === 'SecurityError') {
        alert('⚠️ 当前图片来自远程链接，浏览器安全策略不允许导出标注结果。\n\n请先点击画板上的图片卡片「下载」按钮下载原图，再用工具栏「导入」按钮重新放入画板，然后重新标注即可正常保存。');
      } else {
        alert(`标注保存失败：${err?.message || String(err)}`);
      }
      return null;
    }
  }

  function save() {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const dataUrl = tryExportCanvas(canvas);
    if (dataUrl) onSaved(dataUrl);
  }

  function saveAndUseForEdit() {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const dataUrl = tryExportCanvas(canvas);
    if (dataUrl) onUseForEdit(dataUrl, modalRefs, modalNote);
  }

  return (
    <div style={modalStyles.backdrop}>
      <div style={modalStyles.panel}>
        <div style={modalStyles.header}>
          <div>
            <div style={modalStyles.title}>图片标注 / 圈选修改位置</div>
            <div style={modalStyles.subTitle}>画圈、箭头、矩形、文字说明后保存；右下角可拖动缩放窗口。</div>
          </div>

          <button style={modalStyles.closeBtn} onClick={onClose}>
            关闭
          </button>
        </div>

        <div style={modalStyles.tools}>
          <ToolButton active={annotation.tool === 'pen'} onClick={() => onChange({ ...annotation, tool: 'pen' })}>
            画笔
          </ToolButton>
          <ToolButton active={annotation.tool === 'circle'} onClick={() => onChange({ ...annotation, tool: 'circle' })}>
            圆圈
          </ToolButton>
          <ToolButton active={annotation.tool === 'rect'} onClick={() => onChange({ ...annotation, tool: 'rect' })}>
            矩形
          </ToolButton>
          <ToolButton active={annotation.tool === 'arrow'} onClick={() => onChange({ ...annotation, tool: 'arrow' })}>
            箭头
          </ToolButton>
          <ToolButton active={annotation.tool === 'text'} onClick={() => onChange({ ...annotation, tool: 'text' })}>
            文字
          </ToolButton>

          <input
            style={modalStyles.textInput}
            value={annotation.text}
            onChange={(e) => onChange({ ...annotation, text: e.target.value })}
            placeholder="文字标注内容"
          />

          <select
            style={modalStyles.smallSelect}
            value={annotation.color}
            onChange={(e) => onChange({ ...annotation, color: e.target.value })}
          >
            <option value="#ff3b30">红色</option>
            <option value="#ff9500">橙色</option>
            <option value="#00c853">绿色</option>
            <option value="#2979ff">蓝色</option>
            <option value="#ffffff">白色</option>
          </select>

          <select
            style={modalStyles.smallSelect}
            value={annotation.lineWidth}
            onChange={(e) => onChange({ ...annotation, lineWidth: Number(e.target.value) })}
          >
            <option value={3}>细</option>
            <option value={5}>中</option>
            <option value={8}>粗</option>
          </select>

          <button style={modalStyles.normalBtn} onClick={undo}>
            撤销
          </button>
          <button style={modalStyles.saveBtn} onClick={save}>
            保存标注
          </button>
          <button style={modalStyles.useBtn} onClick={saveAndUseForEdit}>
            带入局部修改
          </button>
        </div>

        <div style={modalStyles.refPanel}>
          <div style={modalStyles.refTitle}>调整参考图上传</div>

          <label style={modalStyles.refUpload}>
            <input type="file" accept="image/*" multiple onChange={handleRefUpload} style={{ display: 'none' }} />
            <span style={modalStyles.refUploadBtn}>上传参考图</span>
            <span style={modalStyles.refUploadText}>可上传要替换的配件、材质、颜色或局部结构图</span>
          </label>

          {modalRefs.length ? (
            <div style={modalStyles.refList}>
              {modalRefs.map((item, index) => (
                <div key={`${item.name}-${index}`} style={modalStyles.refItem}>
                  <img src={item.base64} alt={item.name} style={modalStyles.refThumb} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={modalStyles.refName}>{item.name}</div>
                    <button
                      style={modalStyles.refRemoveBtn}
                      onClick={() => setModalRefs((items) => items.filter((_, i) => i !== index))}
                    >
                      移除
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          <textarea
            style={modalStyles.noteTextarea}
            value={modalNote}
            onChange={(e) => setModalNote(e.target.value)}
            placeholder="这里写清楚圈选位置要怎么改，例如：把红圈位置换成上传参考图里的银色金属卡扣。"
          />
        </div>

        <div style={modalStyles.canvasWrap}>
          <canvas
            ref={canvasRef}
            style={modalStyles.canvas}
            onMouseDown={handleDown}
            onMouseMove={handleMove}
            onMouseUp={handleUp}
            onMouseLeave={handleUp}
          />
        </div>
      </div>
    </div>
  );
}
