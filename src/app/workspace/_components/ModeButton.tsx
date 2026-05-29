/**
 * 左侧导航栏的模式按钮
 *
 * 配合 globals.css 的 .mode-btn / .mode-emoji / .mode-text 等类名使用。
 */

import React from 'react';

export const ModeButton = React.memo(function ModeButton({
  active,
  title,
  sub,
  emoji,
  onClick,
}: {
  active: boolean;
  title: string;
  sub: string;
  emoji: string;
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} className={`mode-btn${active ? ' active' : ''}`}>
      <span className="mode-emoji">{emoji}</span>
      <div className="mode-text">
        <span className="mode-sub">{sub}</span>
        <span className="mode-title">{title}</span>
      </div>
    </button>
  );
});
