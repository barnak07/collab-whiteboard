export type CanvasPattern = 'none' | 'dots' | 'grid';

export type CanvasShadeId =
  | 'white'
  | 'slate'
  | 'cream'
  | 'sage'
  | 'dark'
  | 'charcoal';

export interface CanvasShadePreset {
  id: CanvasShadeId;
  label: string;
  bg: string;
  patternColor: string;
  isDark: boolean;
}

export interface CanvasOptions {
  shadeId: CanvasShadeId;
  pattern: CanvasPattern;
  negative: boolean;
}

export interface ViewportTransformState {
  zoom: number;
  panX: number;
  panY: number;
}

export const CANVAS_SHADES: CanvasShadePreset[] = [
  {
    id: 'white',
    label: 'Pure White',
    bg: '#ffffff',
    patternColor: 'rgba(148, 163, 184, 0.45)',
    isDark: false,
  },
  {
    id: 'slate',
    label: 'Cool Slate',
    bg: '#f8fafc',
    patternColor: '#cbd5e1',
    isDark: false,
  },
  {
    id: 'cream',
    label: 'Warm Cream',
    bg: '#fefce8',
    patternColor: 'rgba(180, 165, 110, 0.42)',
    isDark: false,
  },
  {
    id: 'sage',
    label: 'Soft Sage',
    bg: '#f0fdf4',
    patternColor: 'rgba(110, 160, 130, 0.38)',
    isDark: false,
  },
  {
    id: 'dark',
    label: 'Midnight Slate',
    bg: '#0f172a',
    patternColor: 'rgba(148, 163, 184, 0.25)',
    isDark: true,
  },
  {
    id: 'charcoal',
    label: 'Charcoal',
    bg: '#18181b',
    patternColor: 'rgba(161, 161, 170, 0.25)',
    isDark: true,
  },
];

export const DEFAULT_CANVAS_OPTIONS: CanvasOptions = {
  shadeId: 'slate',
  pattern: 'dots',
  negative: false,
};

export function getCanvasShadePreset(shadeId: CanvasShadeId): CanvasShadePreset {
  return CANVAS_SHADES.find((shade) => shade.id === shadeId) ?? CANVAS_SHADES[1];
}
