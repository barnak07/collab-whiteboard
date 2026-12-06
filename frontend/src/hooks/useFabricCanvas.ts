import { useCallback, useEffect, useRef } from 'react';
import {
  ActiveSelection,
  Canvas,
  Ellipse,
  FabricObject,
  IText,
  Line,
  PencilBrush,
  Point,
  Rect,
  TPointerEvent,
  TPointerEventInfo,
  util,
} from 'fabric';
import { SerializedFabricObject, ServerMessage, ToolType } from '../types/protocol';

interface UseFabricCanvasOptions {
  activeTool: ToolType;
  strokeColor: string;
  strokeWidth: number;
  onShapeUpsert: (shape: SerializedFabricObject, throttle?: boolean) => void;
  onShapeDelete: (ids: string[]) => void;
  onBoardClear: () => void;
  onCursorMove: (x: number, y: number) => void;
  onZoomChange: (zoomPercent: number) => void;
  onViewportChange: () => void;
  onRequestToolChange: (tool: ToolType) => void;
}

const CANVAS_BG = '#f8fafc';

function ensureObjectId(obj: FabricObject): string {
  const existing = obj.get('id') as string | undefined;
  if (typeof existing === 'string' && existing.length > 0) {
    return existing;
  }
  const generated = crypto.randomUUID();
  obj.set('id', generated);
  return generated;
}

function serializeObject(obj: FabricObject): SerializedFabricObject {
  const id = ensureObjectId(obj);
  const raw = obj.toObject(['id']) as SerializedFabricObject;
  raw.id = id;
  return raw;
}

function serializeTargetObjects(target: FabricObject): SerializedFabricObject[] {
  if (target instanceof ActiveSelection) {
    return target.getObjects().map((child) => {
      const matrix = child.calcTransformMatrix();
      const d = util.qrDecompose(matrix);
      const json = serializeObject(child);
      return {
        ...json,
        originX: 'center',
        originY: 'center',
        left: d.translateX,
        top: d.translateY,
        scaleX: d.scaleX,
        scaleY: d.scaleY,
        angle: d.angle,
        skewX: d.skewX,
        skewY: d.skewY,
      };
    });
  }
  return [serializeObject(target)];
}

export function useFabricCanvas({
  activeTool,
  strokeColor,
  strokeWidth,
  onShapeUpsert,
  onShapeDelete,
  onBoardClear,
  onCursorMove,
  onZoomChange,
  onViewportChange,
  onRequestToolChange,
}: UseFabricCanvasOptions) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasElRef = useRef<HTMLCanvasElement | null>(null);
  const fabricRef = useRef<Canvas | null>(null);

  const isApplyingRemoteRef = useRef(false);
  const isSpacePressedRef = useRef(false);

  // Latest UI/callback refs so Fabric listeners never capture stale closures
  const activeToolRef = useRef(activeTool);
  activeToolRef.current = activeTool;
  const strokeColorRef = useRef(strokeColor);
  strokeColorRef.current = strokeColor;
  const strokeWidthRef = useRef(strokeWidth);
  strokeWidthRef.current = strokeWidth;

  const callbacksRef = useRef({
    onShapeUpsert,
    onShapeDelete,
    onBoardClear,
    onCursorMove,
    onZoomChange,
    onViewportChange,
    onRequestToolChange,
  });
  callbacksRef.current = {
    onShapeUpsert,
    onShapeDelete,
    onBoardClear,
    onCursorMove,
    onZoomChange,
    onViewportChange,
    onRequestToolChange,
  };

  // Helper to apply tool interactivity rules to canvas and objects
  const syncToolToCanvas = useCallback((canvas: Canvas, tool: ToolType, color: string, width: number) => {
    const effectiveTool = isSpacePressedRef.current ? 'pan' : tool;
    const isDrawing = effectiveTool === 'pen';
    const isSelect = effectiveTool === 'select';
    const isPan = effectiveTool === 'pan';

    canvas.isDrawingMode = isDrawing;
    canvas.selection = isSelect;

    if (isDrawing) {
      const brush = new PencilBrush(canvas);
      brush.color = color;
      brush.width = width;
      canvas.freeDrawingBrush = brush;
      canvas.defaultCursor = 'crosshair';
    } else if (isPan) {
      canvas.defaultCursor = 'grab';
    } else if (isSelect) {
      canvas.defaultCursor = 'default';
    } else {
      canvas.defaultCursor = 'crosshair';
    }

    if (!isSelect) {
      canvas.discardActiveObject();
    }

    canvas.forEachObject((obj) => {
      obj.selectable = isSelect;
      obj.evented = isSelect;
    });
    canvas.requestRenderAll();
  }, []);

  // Initialize Fabric.js once per mount; dispose cleanly for React Strict Mode
  useEffect(() => {
    const el = canvasElRef.current;
    const container = containerRef.current;
    if (!el || !container) return;

    let disposed = false;

    const canvas = new Canvas(el, {
      width: container.clientWidth || window.innerWidth,
      height: container.clientHeight || window.innerHeight,
      backgroundColor: CANVAS_BG,
      selection: true,
      preserveObjectStacking: true,
    });
    fabricRef.current = canvas;

    syncToolToCanvas(
      canvas,
      activeToolRef.current,
      strokeColorRef.current,
      strokeWidthRef.current,
    );

    const resizeObserver = new ResizeObserver((entries) => {
      if (disposed) return;
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          canvas.setDimensions({ width, height });
          canvas.requestRenderAll();
        }
      }
    });
    resizeObserver.observe(container);

    // Local drawing / panning state inside Fabric's ref lifecycle (never React state)
    let draftShape: FabricObject | null = null;
    let draftOrigin: Point | null = null;
    let panLastClient: { x: number; y: number } | null = null;

    const onPathCreated = (opt: { path: FabricObject }) => {
      if (disposed || isApplyingRemoteRef.current) return;
      const pathObj = opt.path;
      ensureObjectId(pathObj);
      const isSelect = activeToolRef.current === 'select' && !isSpacePressedRef.current;
      pathObj.selectable = isSelect;
      pathObj.evented = isSelect;
      callbacksRef.current.onShapeUpsert(serializeObject(pathObj));
    };

    const onObjectModified = (opt: { target?: FabricObject }) => {
      if (disposed || isApplyingRemoteRef.current || !opt.target) return;
      const serialized = serializeTargetObjects(opt.target);
      for (const item of serialized) {
        callbacksRef.current.onShapeUpsert(item, false);
      }
    };

    const onObjectLiveTransform = (opt: { target?: FabricObject }) => {
      if (disposed || isApplyingRemoteRef.current || !opt.target) return;
      const serialized = serializeTargetObjects(opt.target);
      for (const item of serialized) {
        callbacksRef.current.onShapeUpsert(item, true);
      }
    };

    const onTextChanged = (opt: { target?: FabricObject }) => {
      if (disposed || isApplyingRemoteRef.current || !opt.target) return;
      callbacksRef.current.onShapeUpsert(serializeObject(opt.target), true);
    };

    const onTextEditingExited = (opt: { target?: FabricObject }) => {
      if (disposed || isApplyingRemoteRef.current || !opt.target) return;
      callbacksRef.current.onShapeUpsert(serializeObject(opt.target), false);
    };

    const onMouseDown = (opt: TPointerEventInfo<TPointerEvent>) => {
      if (disposed) return;
      const effectiveTool = isSpacePressedRef.current ? 'pan' : activeToolRef.current;

      if (effectiveTool === 'pan') {
        const evt = opt.e as MouseEvent;
        panLastClient = { x: evt.clientX, y: evt.clientY };
        canvas.defaultCursor = 'grabbing';
        return;
      }

      if (effectiveTool === 'select' || effectiveTool === 'pen') {
        return;
      }

      const scenePt = canvas.getScenePoint(opt.e);
      const color = strokeColorRef.current;
      const width = strokeWidthRef.current;

      if (effectiveTool === 'text') {
        const textObj = new IText('Text', {
          left: scenePt.x,
          top: scenePt.y,
          fill: color,
          fontSize: 22,
          fontFamily: 'Inter, system-ui, sans-serif',
          selectable: true,
          evented: true,
        });
        ensureObjectId(textObj);
        canvas.add(textObj);
        canvas.setActiveObject(textObj);
        textObj.enterEditing();
        textObj.selectAll();
        canvas.requestRenderAll();
        callbacksRef.current.onShapeUpsert(serializeObject(textObj), false);
        callbacksRef.current.onRequestToolChange('select');
        return;
      }

      draftOrigin = scenePt;

      if (effectiveTool === 'rect') {
        draftShape = new Rect({
          left: scenePt.x,
          top: scenePt.y,
          width: 0,
          height: 0,
          fill: 'transparent',
          stroke: color,
          strokeWidth: width,
          strokeUniform: true,
          rx: 4,
          ry: 4,
          selectable: false,
          evented: false,
        });
      } else if (effectiveTool === 'ellipse') {
        draftShape = new Ellipse({
          left: scenePt.x,
          top: scenePt.y,
          rx: 0,
          ry: 0,
          fill: 'transparent',
          stroke: color,
          strokeWidth: width,
          strokeUniform: true,
          selectable: false,
          evented: false,
        });
      } else if (effectiveTool === 'line') {
        draftShape = new Line([scenePt.x, scenePt.y, scenePt.x, scenePt.y], {
          stroke: color,
          strokeWidth: width,
          strokeUniform: true,
          selectable: false,
          evented: false,
        });
      }

      if (draftShape) {
        ensureObjectId(draftShape);
        canvas.add(draftShape);
        canvas.requestRenderAll();
      }
    };

    const onMouseMove = (opt: TPointerEventInfo<TPointerEvent>) => {
      if (disposed) return;
      const scenePt = canvas.getScenePoint(opt.e);
      callbacksRef.current.onCursorMove(scenePt.x, scenePt.y);

      if (panLastClient) {
        const evt = opt.e as MouseEvent;
        const dx = evt.clientX - panLastClient.x;
        const dy = evt.clientY - panLastClient.y;
        panLastClient = { x: evt.clientX, y: evt.clientY };
        canvas.relativePan(new Point(dx, dy));
        callbacksRef.current.onViewportChange();
        return;
      }

      if (!draftShape || !draftOrigin) return;

      if (draftShape instanceof Rect) {
        const left = Math.min(draftOrigin.x, scenePt.x);
        const top = Math.min(draftOrigin.y, scenePt.y);
        const width = Math.abs(scenePt.x - draftOrigin.x);
        const height = Math.abs(scenePt.y - draftOrigin.y);
        draftShape.set({ left, top, width, height });
      } else if (draftShape instanceof Ellipse) {
        const left = Math.min(draftOrigin.x, scenePt.x);
        const top = Math.min(draftOrigin.y, scenePt.y);
        const rx = Math.abs(scenePt.x - draftOrigin.x) / 2;
        const ry = Math.abs(scenePt.y - draftOrigin.y) / 2;
        draftShape.set({ left, top, rx, ry });
      } else if (draftShape instanceof Line) {
        draftShape.set({ x2: scenePt.x, y2: scenePt.y });
      }
      draftShape.setCoords();
      canvas.requestRenderAll();
    };

    const onMouseUp = () => {
      if (disposed) return;

      if (panLastClient) {
        panLastClient = null;
        canvas.defaultCursor =
          isSpacePressedRef.current || activeToolRef.current === 'pan' ? 'grab' : 'default';
      }

      if (!draftShape) return;

      const finished = draftShape;
      draftShape = null;
      draftOrigin = null;

      let tooSmall = false;
      if (finished instanceof Rect) {
        tooSmall = (finished.width ?? 0) < 3 && (finished.height ?? 0) < 3;
      } else if (finished instanceof Ellipse) {
        tooSmall = (finished.rx ?? 0) < 2 && (finished.ry ?? 0) < 2;
      } else if (finished instanceof Line) {
        const dx = (finished.x2 ?? 0) - (finished.x1 ?? 0);
        const dy = (finished.y2 ?? 0) - (finished.y1 ?? 0);
        tooSmall = Math.hypot(dx, dy) < 3;
      }

      if (tooSmall) {
        canvas.remove(finished);
        canvas.requestRenderAll();
        return;
      }

      callbacksRef.current.onShapeUpsert(serializeObject(finished), false);
    };

    const onMouseWheel = (opt: TPointerEventInfo<WheelEvent>) => {
      if (disposed) return;
      const evt = opt.e;
      evt.preventDefault();
      evt.stopPropagation();

      let zoom = canvas.getZoom();
      zoom *= 0.999 ** evt.deltaY;
      zoom = Math.min(4, Math.max(0.2, zoom));

      canvas.zoomToPoint(new Point(evt.offsetX, evt.offsetY), zoom);
      callbacksRef.current.onZoomChange(Math.round(zoom * 100));
      callbacksRef.current.onViewportChange();
    };

    canvas.on('path:created', onPathCreated as unknown as (e: unknown) => void);
    canvas.on('object:modified', onObjectModified);
    canvas.on('object:moving', onObjectLiveTransform);
    canvas.on('object:scaling', onObjectLiveTransform);
    canvas.on('object:rotating', onObjectLiveTransform);
    canvas.on('text:changed', onTextChanged as unknown as (e: unknown) => void);
    canvas.on('text:editing:exited', onTextEditingExited as unknown as (e: unknown) => void);
    canvas.on('mouse:down', onMouseDown);
    canvas.on('mouse:move', onMouseMove);
    canvas.on('mouse:up', onMouseUp);
    canvas.on('mouse:wheel', onMouseWheel);

    // Keyboard shortcuts: Delete/Backspace & Space-to-pan
    const onKeyDown = (e: KeyboardEvent) => {
      const targetEl = e.target as HTMLElement | null;
      if (
        targetEl &&
        (targetEl.tagName === 'INPUT' ||
          targetEl.tagName === 'TEXTAREA' ||
          targetEl.isContentEditable)
      ) {
        return;
      }

      const activeObj = canvas.getActiveObject();
      if (activeObj instanceof IText && activeObj.isEditing) {
        return;
      }

      if (e.code === 'Space' && !isSpacePressedRef.current) {
        e.preventDefault();
        isSpacePressedRef.current = true;
        syncToolToCanvas(
          canvas,
          activeToolRef.current,
          strokeColorRef.current,
          strokeWidthRef.current,
        );
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        const selected = canvas.getActiveObjects();
        if (selected.length === 0) return;
        e.preventDefault();
        const ids = selected.map((obj) => ensureObjectId(obj));
        canvas.discardActiveObject();
        selected.forEach((obj) => canvas.remove(obj));
        canvas.requestRenderAll();
        callbacksRef.current.onShapeDelete(ids);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' && isSpacePressedRef.current) {
        isSpacePressedRef.current = false;
        syncToolToCanvas(
          canvas,
          activeToolRef.current,
          strokeColorRef.current,
          strokeWidthRef.current,
        );
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    return () => {
      disposed = true;
      resizeObserver.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      fabricRef.current = null;
      void canvas.dispose();
    };
  }, [syncToolToCanvas]);

  // One-way imperative sync whenever React UI tool/color/strokeWidth changes
  useEffect(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    syncToolToCanvas(canvas, activeTool, strokeColor, strokeWidth);
  }, [activeTool, strokeColor, strokeWidth, syncToolToCanvas]);

  // Imperatively apply incoming WebSocket canvas messages without touching React state
  const applyRemoteMessage = useCallback(async (message: ServerMessage) => {
    const canvas = fabricRef.current;
    if (!canvas) return;

    const isSelect = activeToolRef.current === 'select' && !isSpacePressedRef.current;

    if (message.type === 'room:init') {
      isApplyingRemoteRef.current = true;
      try {
        canvas.clear();
        canvas.backgroundColor = CANVAS_BG;
        if (message.shapes.length > 0) {
          const enlivened = await util.enlivenObjects<FabricObject>(
            message.shapes as Record<string, unknown>[],
          );
          if (fabricRef.current !== canvas) return;
          enlivened.forEach((obj, index) => {
            const rawId = message.shapes[index]?.id;
            if (rawId) obj.set('id', rawId);
            obj.selectable = isSelect;
            obj.evented = isSelect;
            canvas.add(obj);
          });
        }
        canvas.requestRenderAll();
      } finally {
        isApplyingRemoteRef.current = false;
      }
      return;
    }

    if (message.type === 'shape:upsert') {
      const incoming = message.shape;
      const enlivened = await util.enlivenObjects<FabricObject>([
        incoming as Record<string, unknown>,
      ]);
      if (fabricRef.current !== canvas) return;
      const nextObj = enlivened[0];
      if (!nextObj) return;

      nextObj.set('id', incoming.id);
      nextObj.selectable = isSelect;
      nextObj.evented = isSelect;

      isApplyingRemoteRef.current = true;
      try {
        const objects = canvas.getObjects();
        const existingIndex = objects.findIndex((o) => o.get('id') === incoming.id);
        if (existingIndex >= 0) {
          const existing = objects[existingIndex];
          const wasActive = canvas.getActiveObject() === existing;
          canvas.remove(existing);
          canvas.insertAt(existingIndex, nextObj);
          if (wasActive && isSelect) {
            canvas.setActiveObject(nextObj);
          }
        } else {
          canvas.add(nextObj);
        }
        nextObj.setCoords();
        canvas.requestRenderAll();
      } finally {
        isApplyingRemoteRef.current = false;
      }
      return;
    }

    if (message.type === 'shape:delete') {
      const idSet = new Set(message.ids);
      isApplyingRemoteRef.current = true;
      try {
        const toRemove = canvas.getObjects().filter((obj) => idSet.has(obj.get('id') as string));
        if (toRemove.length > 0) {
          canvas.discardActiveObject();
          toRemove.forEach((obj) => canvas.remove(obj));
          canvas.requestRenderAll();
        }
      } finally {
        isApplyingRemoteRef.current = false;
      }
      return;
    }

    if (message.type === 'board:clear') {
      isApplyingRemoteRef.current = true;
      try {
        canvas.clear();
        canvas.backgroundColor = CANVAS_BG;
        canvas.requestRenderAll();
      } finally {
        isApplyingRemoteRef.current = false;
      }
    }
  }, []);

  const zoomBy = useCallback((factor: number) => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const center = new Point(canvas.getWidth() / 2, canvas.getHeight() / 2);
    const nextZoom = Math.min(4, Math.max(0.2, canvas.getZoom() * factor));
    canvas.zoomToPoint(center, nextZoom);
    callbacksRef.current.onZoomChange(Math.round(nextZoom * 100));
    callbacksRef.current.onViewportChange();
  }, []);

  const resetView = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    canvas.setViewportTransform([1, 0, 0, 1, 0, 0]);
    canvas.requestRenderAll();
    callbacksRef.current.onZoomChange(100);
    callbacksRef.current.onViewportChange();
  }, []);

  const deleteSelected = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const selected = canvas.getActiveObjects();
    if (selected.length === 0) return;
    const ids = selected.map((obj) => ensureObjectId(obj));
    canvas.discardActiveObject();
    selected.forEach((obj) => canvas.remove(obj));
    canvas.requestRenderAll();
    callbacksRef.current.onShapeDelete(ids);
  }, []);

  const clearBoard = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    canvas.clear();
    canvas.backgroundColor = CANVAS_BG;
    canvas.requestRenderAll();
    callbacksRef.current.onBoardClear();
  }, []);

  const worldToScreen = useCallback((wx: number, wy: number): { x: number; y: number } => {
    const canvas = fabricRef.current;
    if (!canvas) return { x: wx, y: wy };
    const pt = util.transformPoint(new Point(wx, wy), canvas.viewportTransform);
    return { x: pt.x, y: pt.y };
  }, []);

  return {
    containerRef,
    canvasElRef,
    applyRemoteMessage,
    zoomBy,
    resetView,
    deleteSelected,
    clearBoard,
    worldToScreen,
  };
}
