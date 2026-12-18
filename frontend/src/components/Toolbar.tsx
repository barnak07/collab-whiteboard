import { useEffect, useRef, useState } from 'react';
import {
  Circle,
  Contrast,
  Eraser,
  EyeOff,
  Flame,
  Grid3X3,
  Hand,
  Lock,
  Minus,
  MousePointer2,
  Pencil,
  Redo2,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Smile,
  Square,
  SquareX,
  Trash2,
  Type,
  Undo2,
  WandSparkles,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { MagicSnapNotice } from '../hooks/useFabricCanvas';
import {
  CANVAS_SHADES,
  CanvasOptions,
  CanvasPattern,
} from '../types/canvasOptions';
import { EraserScope, ToolType } from '../types/protocol';

const EMOJI_CHOICES = ['👍', '👏', '❤️', '😂', '👀', '❓', '🔥', '🎉'];

interface ToolbarProps {
  activeTool: ToolType;
  eraserScope: EraserScope;
  allowAllEraser: boolean;
  selectedEmoji: string;
  scratchpadMode: boolean;
  scratchpadCount: number;
  magicSnapNotice: MagicSnapNotice | null;
  strokeColor: string;
  strokeWidth: number;
  zoomPercent: number;
  canUndo: boolean;
  canRedo: boolean;
  canvasOptions: CanvasOptions;
  onSelectTool: (tool: ToolType) => void;
  onSelectEraserScope: (scope: EraserScope) => void;
  onTriggerEmoji: (emoji: string) => void;
  onToggleScratchpadMode: () => void;
  onPublishScratchpad: () => void;
  onDiscardScratchpad: () => void;
  onKeepRawMagicSnap: () => void;
  onSelectColor: (color: string) => void;
  onSelectWidth: (width: number) => void;
  onChangeCanvasOptions: (next: CanvasOptions) => void;
  onUndo: () => void;
  onRedo: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetView: () => void;
  onDeleteSelected: () => void;
  onClearBoard: () => void;
}

const TOOLS: { id: ToolType; label: string; icon: typeof MousePointer2 }[] = [
  { id: 'select', label: 'Select (V)', icon: MousePointer2 },
  { id: 'pan', label: 'Pan (H / Space)', icon: Hand },
  { id: 'pen', label: 'Pen (P)', icon: Pencil },
  { id: 'magic-pen', label: 'Magic Pen (M)', icon: WandSparkles },
  { id: 'eraser', label: 'Stroke Eraser (E)', icon: Eraser },
  { id: 'laser', label: 'Laser Pointer (X)', icon: Flame },
  { id: 'rect', label: 'Rectangle (R)', icon: Square },
  { id: 'ellipse', label: 'Ellipse (O)', icon: Circle },
  { id: 'line', label: 'Line (L)', icon: Minus },
  { id: 'text', label: 'Text (T)', icon: Type },
];

const COLORS = [
  '#1e293b',
  '#ffffff',
  '#ef4444',
  '#f59e0b',
  '#10b981',
  '#3b82f6',
  '#8b5cf6',
  '#ec4899',
];

const STROKE_WIDTHS = [2, 4, 8];

const PATTERNS: { id: CanvasPattern; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'dots', label: 'Dots' },
  { id: 'grid', label: 'Grid' },
];

export function Toolbar({
  activeTool,
  eraserScope,
  allowAllEraser,
  selectedEmoji,
  scratchpadMode,
  scratchpadCount,
  magicSnapNotice,
  strokeColor,
  strokeWidth,
  zoomPercent,
  canUndo,
  canRedo,
  canvasOptions,
  onSelectTool,
  onSelectEraserScope,
  onTriggerEmoji,
  onToggleScratchpadMode,
  onPublishScratchpad,
  onDiscardScratchpad,
  onKeepRawMagicSnap,
  onSelectColor,
  onSelectWidth,
  onChangeCanvasOptions,
  onUndo,
  onRedo,
  onZoomIn,
  onZoomOut,
  onResetView,
  onDeleteSelected,
  onClearBoard,
}: ToolbarProps) {
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [eraserMenuOpen, setEraserMenuOpen] = useState(false);
  const optionsAnchorRef = useRef<HTMLDivElement | null>(null);
  const emojiAnchorRef = useRef<HTMLDivElement | null>(null);
  const eraserAnchorRef = useRef<HTMLDivElement | null>(null);

  const effectiveScope: EraserScope = allowAllEraser ? eraserScope : 'own';

  useEffect(() => {
    if (activeTool !== 'eraser') {
      setEraserMenuOpen(false);
    }
  }, [activeTool]);

  useEffect(() => {
    if (!optionsOpen && !emojiOpen && !eraserMenuOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        optionsOpen &&
        optionsAnchorRef.current &&
        !optionsAnchorRef.current.contains(target)
      ) {
        setOptionsOpen(false);
      }
      if (
        emojiOpen &&
        emojiAnchorRef.current &&
        !emojiAnchorRef.current.contains(target)
      ) {
        setEmojiOpen(false);
      }
      if (
        eraserMenuOpen &&
        eraserAnchorRef.current &&
        !eraserAnchorRef.current.contains(target)
      ) {
        setEraserMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOptionsOpen(false);
        setEmojiOpen(false);
        setEraserMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [optionsOpen, emojiOpen, eraserMenuOpen]);

  const showSubpills =
    Boolean(magicSnapNotice) ||
    scratchpadMode ||
    scratchpadCount > 0;

  return (
    <aside className="floating-toolbar" aria-label="Whiteboard tools">
      {showSubpills && (
        <div className="toolbar-subpills">
          {magicSnapNotice && (
            <div className="subpill-card magic-snap-pill">
              <span className="magic-snap-label">{magicSnapNotice.label}</span>
              <button
                type="button"
                className="magic-keep-raw-btn"
                onClick={onKeepRawMagicSnap}
              >
                Keep Raw
              </button>
            </div>
          )}

          {(scratchpadMode || scratchpadCount > 0) && (
            <div className="subpill-card scratchpad-pill">
              <span className="scratchpad-pill-status">
                {scratchpadMode ? 'Scratchpad (Local Only)' : 'Local Drafts'}
                {scratchpadCount > 0 ? ` · ${scratchpadCount}` : ''}
              </span>
              {scratchpadCount > 0 && (
                <>
                  <button
                    type="button"
                    className="scratchpad-publish-btn"
                    onClick={onPublishScratchpad}
                    title="Publish local drafts to everyone in the room"
                  >
                    <Send size={12} />
                    <span>Publish</span>
                  </button>
                  <button
                    type="button"
                    className="scratchpad-discard-btn"
                    onClick={onDiscardScratchpad}
                    title="Discard local drafts"
                  >
                    Discard
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}

      <div className="toolbar-group">
        {TOOLS.map(({ id, label, icon: Icon }) => {
          if (id === 'eraser') {
            return (
              <div key={id} className="eraser-tool-anchor" ref={eraserAnchorRef}>
                <button
                  type="button"
                  className={`tool-btn ${activeTool === 'eraser' ? 'active' : ''} eraser-tool-btn`}
                  onClick={() => {
                    if (activeTool !== 'eraser') {
                      onSelectTool('eraser');
                      setEraserMenuOpen(true);
                    } else {
                      setEraserMenuOpen((open) => !open);
                    }
                  }}
                  title={`${label} — ${
                    effectiveScope === 'own'
                      ? allowAllEraser
                        ? 'Own strokes only (click to switch)'
                        : 'Own strokes only (All locked by Admin)'
                      : 'All strokes (click to switch)'
                  }`}
                  aria-label={label}
                  aria-pressed={activeTool === 'eraser'}
                  aria-expanded={eraserMenuOpen}
                >
                  <Icon size={18} />
                  <span
                    className={`eraser-scope-tag ${effectiveScope}`}
                    aria-hidden="true"
                  >
                    {effectiveScope === 'own' ? 'O' : 'A'}
                  </span>
                </button>

                {eraserMenuOpen && (
                  <div
                    className="subpill-card eraser-scope-pill eraser-scope-popover"
                    role="group"
                    aria-label="Eraser target scope"
                  >
                    <span className="eraser-scope-title">Erase</span>
                    <button
                      type="button"
                      className={`eraser-scope-btn ${effectiveScope === 'own' ? 'active' : ''}`}
                      onClick={() => {
                        onSelectEraserScope('own');
                        setEraserMenuOpen(false);
                      }}
                      title="Erase only your own strokes and shapes"
                      aria-pressed={effectiveScope === 'own'}
                    >
                      Own
                    </button>
                    <button
                      type="button"
                      className={`eraser-scope-btn danger ${effectiveScope === 'all' ? 'active' : ''}`}
                      disabled={!allowAllEraser}
                      onClick={() => {
                        if (!allowAllEraser) return;
                        onSelectEraserScope('all');
                        setEraserMenuOpen(false);
                      }}
                      title={
                        allowAllEraser
                          ? "Erase everyone's strokes and shapes"
                          : 'Locked by room admin — only Own eraser is allowed'
                      }
                      aria-pressed={effectiveScope === 'all'}
                    >
                      {!allowAllEraser && <Lock size={11} />}
                      <span>All</span>
                    </button>
                  </div>
                )}
              </div>
            );
          }

          return (
            <button
              key={id}
              type="button"
              className={`tool-btn ${activeTool === id ? 'active' : ''}`}
              onClick={() => onSelectTool(id)}
              title={label}
              aria-label={label}
              aria-pressed={activeTool === id}
            >
              <Icon size={18} />
            </button>
          );
        })}

        <div className="emoji-tab-anchor" ref={emojiAnchorRef}>
          <button
            type="button"
            className={`tool-btn ${activeTool === 'emoji' || emojiOpen ? 'active' : ''}`}
            onClick={() => setEmojiOpen((open) => !open)}
            title="Emoji Reactions (pop & click-to-place)"
            aria-label="Emoji Reactions"
            aria-expanded={emojiOpen}
          >
            <Smile size={18} />
          </button>

          {emojiOpen && (
            <div
              className="emoji-popover"
              role="dialog"
              aria-label="Emoji reactions"
            >
              <div className="canvas-options-label">Reactions</div>
              <div className="emoji-grid">
                {EMOJI_CHOICES.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    className={`emoji-choice-btn ${
                      activeTool === 'emoji' && selectedEmoji === emoji
                        ? 'active'
                        : ''
                    }`}
                    onClick={() => {
                      onTriggerEmoji(emoji);
                      onSelectTool('emoji');
                      setEmojiOpen(false);
                    }}
                    title={`React with ${emoji} (click board to place more)`}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="toolbar-divider" />

      <div className="toolbar-group" aria-label="Stroke colors">
        {COLORS.map((color) => (
          <button
            key={color}
            type="button"
            className={`color-swatch ${strokeColor === color ? 'active' : ''}`}
            style={{ backgroundColor: color }}
            onClick={() => onSelectColor(color)}
            title={`Color ${color}`}
            aria-label={`Select color ${color}`}
          />
        ))}
      </div>

      <div className="toolbar-divider" />

      <div className="toolbar-group" aria-label="Stroke widths">
        {STROKE_WIDTHS.map((width) => (
          <button
            key={width}
            type="button"
            className={`width-btn ${strokeWidth === width ? 'active' : ''}`}
            onClick={() => onSelectWidth(width)}
            title={`Stroke width ${width}px`}
            aria-label={`Stroke width ${width}px`}
          >
            <span
              className="width-dot"
              style={{ width: width + 4, height: width + 4 }}
            />
          </button>
        ))}
      </div>

      <div className="toolbar-divider" />

      <div className="toolbar-group">
        <button
          type="button"
          className="tool-btn"
          onClick={onZoomOut}
          title="Zoom out"
          aria-label="Zoom out"
        >
          <ZoomOut size={18} />
        </button>
        <button
          type="button"
          className="zoom-readout"
          onClick={onResetView}
          title="Reset pan & zoom"
          aria-label="Reset pan and zoom"
        >
          {zoomPercent}%
        </button>
        <button
          type="button"
          className="tool-btn"
          onClick={onZoomIn}
          title="Zoom in"
          aria-label="Zoom in"
        >
          <ZoomIn size={18} />
        </button>
      </div>

      <div className="toolbar-divider" />

      <div className="toolbar-group">
        <button
          type="button"
          className="tool-btn"
          onClick={onUndo}
          disabled={!canUndo}
          title="Undo your last action (Ctrl+Z)"
          aria-label="Undo"
        >
          <Undo2 size={18} />
        </button>
        <button
          type="button"
          className="tool-btn"
          onClick={onRedo}
          disabled={!canRedo}
          title="Redo your action (Ctrl+Shift+Z / Ctrl+Y)"
          aria-label="Redo"
        >
          <Redo2 size={18} />
        </button>
      </div>

      <div className="toolbar-divider" />

      <div className="toolbar-group">
        <button
          type="button"
          className="tool-btn"
          onClick={onDeleteSelected}
          title="Delete selected (Del)"
          aria-label="Delete selected"
        >
          <SquareX size={18} />
        </button>
        <button
          type="button"
          className="tool-btn danger"
          onClick={onClearBoard}
          title="Clear board for everyone"
          aria-label="Clear board"
        >
          <Trash2 size={18} />
        </button>
        <button
          type="button"
          className="tool-btn"
          onClick={onResetView}
          title="Reset view"
          aria-label="Reset view"
        >
          <RotateCcw size={16} />
        </button>
      </div>

      <div className="toolbar-divider" />

      <div className="toolbar-group canvas-options-anchor" ref={optionsAnchorRef}>
        <button
          type="button"
          className={`tool-btn ${scratchpadMode ? 'scratchpad-active' : ''}`}
          onClick={onToggleScratchpadMode}
          title={
            scratchpadMode
              ? 'Scratchpad ON (Local Only) — Click to return to shared drawing'
              : 'Scratchpad Mode — Draw privately, then publish when ready'
          }
          aria-label="Toggle local scratchpad mode"
          aria-pressed={scratchpadMode}
        >
          <EyeOff size={17} />
        </button>

        <button
          type="button"
          className={`tool-btn ${optionsOpen || canvasOptions.negative ? 'active' : ''}`}
          onClick={() => setOptionsOpen((open) => !open)}
          title="Canvas options (shades, pattern, negative)"
          aria-label="Canvas options"
          aria-expanded={optionsOpen}
        >
          <SlidersHorizontal size={17} />
        </button>

        {optionsOpen && (
          <div
            className="canvas-options-popover"
            role="dialog"
            aria-label="Canvas options"
          >
            <div className="canvas-options-section">
              <div className="canvas-options-label">Background Shade</div>
              <div className="canvas-shade-grid">
                {CANVAS_SHADES.map((shade) => (
                  <button
                    key={shade.id}
                    type="button"
                    className={`canvas-shade-btn ${
                      canvasOptions.shadeId === shade.id ? 'active' : ''
                    }`}
                    style={{ backgroundColor: shade.bg }}
                    onClick={() =>
                      onChangeCanvasOptions({
                        ...canvasOptions,
                        shadeId: shade.id,
                      })
                    }
                    title={shade.label}
                    aria-label={shade.label}
                    aria-pressed={canvasOptions.shadeId === shade.id}
                  />
                ))}
              </div>
            </div>

            <div className="canvas-options-section">
              <div className="canvas-options-label">
                <Grid3X3 size={13} />
                <span>Pattern</span>
              </div>
              <div className="canvas-pattern-group">
                {PATTERNS.map((pat) => (
                  <button
                    key={pat.id}
                    type="button"
                    className={`canvas-pattern-btn ${
                      canvasOptions.pattern === pat.id ? 'active' : ''
                    }`}
                    onClick={() =>
                      onChangeCanvasOptions({
                        ...canvasOptions,
                        pattern: pat.id,
                      })
                    }
                    aria-pressed={canvasOptions.pattern === pat.id}
                  >
                    {pat.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="canvas-options-section">
              <button
                type="button"
                className={`canvas-negative-btn ${
                  canvasOptions.negative ? 'active' : ''
                }`}
                onClick={() =>
                  onChangeCanvasOptions({
                    ...canvasOptions,
                    negative: !canvasOptions.negative,
                  })
                }
                aria-pressed={canvasOptions.negative}
              >
                <Contrast size={15} />
                <span>Negative (Invert Colors)</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
