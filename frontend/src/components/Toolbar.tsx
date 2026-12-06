import {
  Circle,
  Eraser,
  Hand,
  Minus,
  MousePointer2,
  Pencil,
  RotateCcw,
  Square,
  Trash2,
  Type,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { ToolType } from '../types/protocol';

interface ToolbarProps {
  activeTool: ToolType;
  strokeColor: string;
  strokeWidth: number;
  zoomPercent: number;
  onSelectTool: (tool: ToolType) => void;
  onSelectColor: (color: string) => void;
  onSelectWidth: (width: number) => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetView: () => void;
  onDeleteSelected: () => void;
  onClearBoard: () => void;
}

const TOOLS: { id: ToolType; label: string; icon: typeof MousePointer2 }[] = [
  { id: 'select', label: 'Select (V)', icon: MousePointer2 },
  { id: 'pan', label: 'Pan (Space)', icon: Hand },
  { id: 'pen', label: 'Pen', icon: Pencil },
  { id: 'rect', label: 'Rectangle', icon: Square },
  { id: 'ellipse', label: 'Ellipse', icon: Circle },
  { id: 'line', label: 'Line', icon: Minus },
  { id: 'text', label: 'Text', icon: Type },
];

const COLORS = [
  '#1e293b',
  '#ef4444',
  '#f59e0b',
  '#10b981',
  '#3b82f6',
  '#8b5cf6',
  '#ec4899',
];

const STROKE_WIDTHS = [2, 4, 8];

export function Toolbar({
  activeTool,
  strokeColor,
  strokeWidth,
  zoomPercent,
  onSelectTool,
  onSelectColor,
  onSelectWidth,
  onZoomIn,
  onZoomOut,
  onResetView,
  onDeleteSelected,
  onClearBoard,
}: ToolbarProps) {
  return (
    <aside className="floating-toolbar" aria-label="Whiteboard tools">
      <div className="toolbar-group">
        {TOOLS.map(({ id, label, icon: Icon }) => (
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
        ))}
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
          onClick={onDeleteSelected}
          title="Delete selected (Del)"
          aria-label="Delete selected"
        >
          <Eraser size={18} />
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
    </aside>
  );
}
