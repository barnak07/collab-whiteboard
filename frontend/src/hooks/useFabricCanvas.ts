import { useCallback, useEffect, useRef } from 'react';
import {
  ActiveSelection,
  Canvas,
  Ellipse,
  FabricObject,
  InteractiveFabricObject,
  IText,
  Line,
  Path,
  PencilBrush,
  Point,
  Rect,
  Shadow,
  TPointerEvent,
  TPointerEventInfo,
  util,
} from 'fabric';

Object.assign(InteractiveFabricObject.ownDefaults, {
  transparentCorners: false,
  cornerColor: '#ffffff',
  cornerStrokeColor: '#2563eb',
  borderColor: '#2563eb',
  borderScaleFactor: 1.5,
  cornerStyle: 'circle',
  cornerSize: 10,
  touchCornerSize: 22,
  padding: 6,
});
import { HistoryEntry, HistoryStatus, LocalHistoryStack } from './history';
import { ViewportTransformState } from '../types/canvasOptions';
import {
  EraserScope,
  SerializedFabricObject,
  ServerMessage,
  ToolType,
  WorldRectBounds,
} from '../types/protocol';
import { findObjectsHitByEraserSegment } from '../utils/eraserHitTest';
import { beautifyMagicPath } from '../utils/magicPen';

export interface MagicSnapNotice {
  snappedId: string;
  rawShape: SerializedFabricObject;
  label: string;
}

interface UseFabricCanvasOptions {
  roomId: string;
  clientId: string;
  activeTool: ToolType;
  eraserScope: EraserScope;
  allowAllEraser: boolean;
  strokeColor: string;
  strokeWidth: number;
  spotlightClientId: string | null;
  scratchpadMode: boolean;
  activeGameBounds: WorldRectBounds | null;
  onShapeUpsert: (shape: SerializedFabricObject, throttle?: boolean) => void;
  onShapeDelete: (ids: string[]) => void;
  onBoardClear: () => void;
  onCursorMove: (x: number, y: number) => void;
  onLaserPoint?: (strokeId: string, x: number, y: number, ended: boolean) => void;
  onEmojiCanvasClick?: (x: number, y: number) => void;
  onMagicSnap?: (notice: MagicSnapNotice) => void;
  onScratchpadCountChange?: (count: number) => void;
  onZoomChange: (zoomPercent: number) => void;
  onViewportChange: (viewport: ViewportTransformState, isManual: boolean) => void;
  onRequestToolChange: (tool: ToolType) => void;
  onSpacePressedChange?: (pressed: boolean) => void;
  onHistoryStatusChange?: (status: HistoryStatus) => void;
}

const ERASER_CURSOR =
  `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='22' height='22' viewBox='0 0 22 22'%3E%3Ccircle cx='11' cy='11' r='9' fill='rgba(239,68,68,0.14)' stroke='%23ef4444' stroke-width='1.5'/%3E%3C/svg%3E") 11 11, crosshair`;

function isPointInBounds(
  pt: { x: number; y: number },
  bounds: WorldRectBounds | null,
): boolean {
  if (!bounds) return false;
  return (
    pt.x >= bounds.left &&
    pt.x <= bounds.right &&
    pt.y >= bounds.top &&
    pt.y <= bounds.bottom
  );
}

function doesObjectOverlapBounds(
  obj: FabricObject,
  bounds: WorldRectBounds | null,
): boolean {
  if (!bounds) return false;
  const bbox = obj.getBoundingRect();
  return !(
    bbox.left + bbox.width < bounds.left ||
    bbox.left > bounds.right ||
    bbox.top + bbox.height < bounds.top ||
    bbox.top > bounds.bottom
  );
}

function readViewportTransform(canvas: Canvas): ViewportTransformState {
  const vpt = canvas.viewportTransform;
  return {
    zoom: vpt[0] || 1,
    panX: vpt[4] || 0,
    panY: vpt[5] || 0,
  };
}

function ensureObjectId(obj: FabricObject): string {
  const existing = obj.get('id') as string | undefined;
  if (typeof existing === 'string' && existing.length > 0) {
    return existing;
  }
  const generated = crypto.randomUUID();
  obj.set('id', generated);
  return generated;
}

function ensureObjectOwner(obj: FabricObject, ownerId: string): string {
  const existing = obj.get('ownerId') as string | undefined;
  if (typeof existing === 'string' && existing.length > 0) {
    return existing;
  }
  obj.set('ownerId', ownerId);
  return ownerId;
}

function applyScratchpadVisual(obj: FabricObject, isScratchpad: boolean): void {
  obj.set('isScratchpad', isScratchpad || undefined);
  if (isScratchpad) {
    obj.set(
      'shadow',
      new Shadow({
        color: 'rgba(139, 92, 246, 0.45)',
        blur: 10,
        offsetX: 0,
        offsetY: 0,
      }),
    );
  } else {
    obj.set('shadow', null);
  }
}

function applySpotlightToObject(
  obj: FabricObject,
  spotlightClientId: string | null,
): void {
  if (obj.get('_baseOpacity') === undefined) {
    obj.set('_baseOpacity', obj.opacity ?? 1);
  }
  const baseOpacity = (obj.get('_baseOpacity') as number | undefined) ?? 1;
  if (!spotlightClientId) {
    obj.set('opacity', baseOpacity);
    return;
  }
  const isMatch = obj.get('ownerId') === spotlightClientId;
  obj.set('opacity', isMatch ? baseOpacity : Math.min(baseOpacity, 0.18));
}

function serializeObject(obj: FabricObject): SerializedFabricObject {
  const id = ensureObjectId(obj);
  const raw = obj.toObject(['id', 'ownerId', 'isScratchpad']) as SerializedFabricObject;
  raw.id = id;
  const ownerId = obj.get('ownerId') as string | undefined;
  if (typeof ownerId === 'string' && ownerId.length > 0) {
    raw.ownerId = ownerId;
  }
  const baseOpacity = obj.get('_baseOpacity') as number | undefined;
  if (typeof baseOpacity === 'number') {
    raw.opacity = baseOpacity;
  }
  if (obj.get('isScratchpad')) {
    raw.isScratchpad = true;
  } else {
    delete raw.isScratchpad;
  }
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
  roomId,
  clientId,
  activeTool,
  eraserScope,
  allowAllEraser,
  strokeColor,
  strokeWidth,
  spotlightClientId,
  scratchpadMode,
  activeGameBounds,
  onShapeUpsert,
  onShapeDelete,
  onBoardClear,
  onCursorMove,
  onLaserPoint,
  onEmojiCanvasClick,
  onMagicSnap,
  onScratchpadCountChange,
  onZoomChange,
  onViewportChange,
  onRequestToolChange,
  onSpacePressedChange,
  onHistoryStatusChange,
}: UseFabricCanvasOptions) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasElRef = useRef<HTMLCanvasElement | null>(null);
  const fabricRef = useRef<Canvas | null>(null);

  const isApplyingRemoteRef = useRef(false);
  const isApplyingHistoryRef = useRef(false);
  const isSpacePressedRef = useRef(false);

  const historyRef = useRef<LocalHistoryStack>(new LocalHistoryStack());
  const opQueueRef = useRef<Promise<void>>(Promise.resolve());
  const activeRoomIdRef = useRef<string>(roomId);

  // Latest UI/callback refs so Fabric listeners never capture stale closures
  const clientIdRef = useRef(clientId);
  clientIdRef.current = clientId;
  const activeToolRef = useRef(activeTool);
  activeToolRef.current = activeTool;
  const eraserScopeRef = useRef(eraserScope);
  eraserScopeRef.current = eraserScope;
  const allowAllEraserRef = useRef(allowAllEraser);
  allowAllEraserRef.current = allowAllEraser;
  const strokeColorRef = useRef(strokeColor);
  strokeColorRef.current = strokeColor;
  const strokeWidthRef = useRef(strokeWidth);
  strokeWidthRef.current = strokeWidth;
  const spotlightClientIdRef = useRef(spotlightClientId);
  spotlightClientIdRef.current = spotlightClientId;
  const scratchpadModeRef = useRef(scratchpadMode);
  scratchpadModeRef.current = scratchpadMode;
  const activeGameBoundsRef = useRef(activeGameBounds);
  activeGameBoundsRef.current = activeGameBounds;

  const callbacksRef = useRef({
    onShapeUpsert,
    onShapeDelete,
    onBoardClear,
    onCursorMove,
    onLaserPoint,
    onEmojiCanvasClick,
    onMagicSnap,
    onScratchpadCountChange,
    onZoomChange,
    onViewportChange,
    onRequestToolChange,
    onSpacePressedChange,
    onHistoryStatusChange,
  });
  callbacksRef.current = {
    onShapeUpsert,
    onShapeDelete,
    onBoardClear,
    onCursorMove,
    onLaserPoint,
    onEmojiCanvasClick,
    onMagicSnap,
    onScratchpadCountChange,
    onZoomChange,
    onViewportChange,
    onRequestToolChange,
    onSpacePressedChange,
    onHistoryStatusChange,
  };

  const syncScratchpadCount = useCallback((canvas: Canvas) => {
    const count = canvas
      .getObjects()
      .filter((obj) => Boolean(obj.get('isScratchpad'))).length;
    callbacksRef.current.onScratchpadCountChange?.(count);
  }, []);

  const emitHistoryStatus = useCallback(() => {
    callbacksRef.current.onHistoryStatusChange?.(historyRef.current.getStatus());
  }, []);

  const pushHistory = useCallback(
    (entry: HistoryEntry) => {
      if (isApplyingRemoteRef.current || isApplyingHistoryRef.current) return;
      historyRef.current.push(entry);
      emitHistoryStatus();
    },
    [emitHistoryStatus],
  );

  const clearHistory = useCallback(() => {
    historyRef.current.clear();
    emitHistoryStatus();
  }, [emitHistoryStatus]);

  const enqueueCanvasOp = useCallback((task: () => Promise<void>) => {
    const next = opQueueRef.current.then(task, task);
    opQueueRef.current = next;
    return next;
  }, []);

  // Reset local history only when switching to a different room
  useEffect(() => {
    if (activeRoomIdRef.current !== roomId) {
      activeRoomIdRef.current = roomId;
      clearHistory();
    }
  }, [roomId, clearHistory]);

  // Helper to apply tool interactivity rules to canvas and objects
  const syncToolToCanvas = useCallback((canvas: Canvas, tool: ToolType, color: string, width: number) => {
    const effectiveTool = isSpacePressedRef.current ? 'pan' : tool;
    const isDrawing = effectiveTool === 'pen' || effectiveTool === 'magic-pen';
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
    } else if (effectiveTool === 'eraser') {
      canvas.defaultCursor = ERASER_CURSOR;
    } else if (effectiveTool === 'emoji') {
      canvas.defaultCursor = 'pointer';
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

    // Local drawing / panning / erasing / laser / history-capture state inside Fabric's ref lifecycle
    let draftShape: FabricObject | null = null;
    let draftOrigin: Point | null = null;
    let panLastClient: { x: number; y: number } | null = null;
    let isErasing = false;
    let lastEraseScenePt: Point | null = null;
    let erasedBatch: SerializedFabricObject[] = [];
    let activeLaserStrokeId: string | null = null;
    let lastLaserPt: Point | null = null;
    let pendingTransformBefore: SerializedFabricObject[] | null = null;
    const textBeforeEditMap = new Map<string, SerializedFabricObject>();
    let newlyCreatedTextId: string | null = null;

    const emitUpsertIfShared = (serialized: SerializedFabricObject, throttle?: boolean) => {
      if (serialized.isScratchpad) return;
      callbacksRef.current.onShapeUpsert(serialized, throttle);
    };

    const emitDeleteIfShared = (serializedShapes: SerializedFabricObject[]) => {
      const sharedIds = serializedShapes
        .filter((s) => !s.isScratchpad)
        .map((s) => s.id);
      if (sharedIds.length > 0) {
        callbacksRef.current.onShapeDelete(sharedIds);
      }
    };

    const removeObjectsWithHistory = (targets: FabricObject[]) => {
      const deletable = allowAllEraserRef.current
        ? targets
        : targets.filter((obj) => {
            const owner = obj.get('ownerId') as string | undefined;
            return Boolean(obj.get('isScratchpad')) || !owner || owner === clientIdRef.current;
          });
      if (deletable.length === 0) return;
      canvas.discardActiveObject();
      const serialized = deletable.map((obj) => serializeObject(obj));
      deletable.forEach((obj) => canvas.remove(obj));
      canvas.requestRenderAll();
      syncScratchpadCount(canvas);
      pushHistory({ type: 'delete', shapes: serialized });
      emitDeleteIfShared(serialized);
    };

    const finishEraseDrag = () => {
      if (!isErasing) return;
      isErasing = false;
      lastEraseScenePt = null;
      if (erasedBatch.length > 0) {
        pushHistory({ type: 'delete', shapes: erasedBatch });
        erasedBatch = [];
      }
    };

    const finishLaserStroke = () => {
      if (!activeLaserStrokeId || !lastLaserPt) return;
      callbacksRef.current.onLaserPoint?.(
        activeLaserStrokeId,
        lastLaserPt.x,
        lastLaserPt.y,
        true,
      );
      activeLaserStrokeId = null;
      lastLaserPt = null;
    };

    const eraseBetween = (fromPt: Point, toPt: Point) => {
      const bounds = activeGameBoundsRef.current;
      if (isPointInBounds(fromPt, bounds) || isPointInBounds(toPt, bounds)) {
        return;
      }
      const radiusScene = 10 / Math.max(0.2, canvas.getZoom());
      const effectiveScope: EraserScope = allowAllEraserRef.current
        ? eraserScopeRef.current
        : 'own';
      const hits = findObjectsHitByEraserSegment(
        canvas.getObjects(),
        fromPt,
        toPt,
        radiusScene,
        effectiveScope,
        clientIdRef.current,
      );
      if (hits.length === 0) return;

      const serialized = hits.map((obj) => serializeObject(obj));
      erasedBatch.push(...serialized);
      hits.forEach((obj) => canvas.remove(obj));
      canvas.requestRenderAll();
      syncScratchpadCount(canvas);
      emitDeleteIfShared(serialized);
    };

    const onPathCreated = (opt: { path: FabricObject }) => {
      if (disposed || isApplyingRemoteRef.current || isApplyingHistoryRef.current) return;
      const pathObj = opt.path;
      if (doesObjectOverlapBounds(pathObj, activeGameBoundsRef.current)) {
        canvas.remove(pathObj);
        canvas.requestRenderAll();
        return;
      }
      const isSelect = activeToolRef.current === 'select' && !isSpacePressedRef.current;

      if (activeToolRef.current === 'magic-pen' && !isSpacePressedRef.current) {
        const result = beautifyMagicPath(
          pathObj as Path,
          strokeColorRef.current,
          strokeWidthRef.current,
          isSelect,
        );
        if (result.kind !== 'raw') {
          ensureObjectId(pathObj);
          ensureObjectOwner(pathObj, clientIdRef.current);
          if (scratchpadModeRef.current) {
            applyScratchpadVisual(pathObj, true);
          }
          const rawSerialized = serializeObject(pathObj);
          canvas.remove(pathObj);

          const snappedObj = result.shape;
          const snappedId = ensureObjectId(snappedObj);
          ensureObjectOwner(snappedObj, clientIdRef.current);
          if (scratchpadModeRef.current) {
            applyScratchpadVisual(snappedObj, true);
          }
          snappedObj.selectable = true;
          snappedObj.evented = true;
          applySpotlightToObject(snappedObj, spotlightClientIdRef.current);
          canvas.add(snappedObj);
          snappedObj.setCoords();
          canvas.setActiveObject(snappedObj);
          canvas.requestRenderAll();

          const snappedSerialized = serializeObject(snappedObj);
          pushHistory({ type: 'create', shapes: [snappedSerialized] });
          emitUpsertIfShared(snappedSerialized, false);
          syncScratchpadCount(canvas);
          callbacksRef.current.onMagicSnap?.({
            snappedId,
            rawShape: rawSerialized,
            label: result.label,
          });
          callbacksRef.current.onRequestToolChange('select');
          return;
        }
      }

      ensureObjectId(pathObj);
      ensureObjectOwner(pathObj, clientIdRef.current);
      if (scratchpadModeRef.current) {
        applyScratchpadVisual(pathObj, true);
      }
      applySpotlightToObject(pathObj, spotlightClientIdRef.current);
      pathObj.selectable = isSelect;
      pathObj.evented = isSelect;
      const serialized = serializeObject(pathObj);
      syncScratchpadCount(canvas);
      pushHistory({ type: 'create', shapes: [serialized] });
      emitUpsertIfShared(serialized);
    };

    const onBeforeTransform = (opt: { transform?: { target?: FabricObject } }) => {
      if (disposed || isApplyingRemoteRef.current || isApplyingHistoryRef.current) return;
      const target = opt.transform?.target;
      if (!target) return;
      pendingTransformBefore = serializeTargetObjects(target);
    };

    const onObjectModified = (opt: { target?: FabricObject }) => {
      if (disposed || isApplyingRemoteRef.current || isApplyingHistoryRef.current || !opt.target) {
        pendingTransformBefore = null;
        return;
      }
      const serializedAfter = serializeTargetObjects(opt.target);
      if (pendingTransformBefore && pendingTransformBefore.length > 0) {
        pushHistory({
          type: 'modify',
          before: pendingTransformBefore,
          after: serializedAfter,
        });
      }
      pendingTransformBefore = null;
      for (const item of serializedAfter) {
        emitUpsertIfShared(item, false);
      }
    };

    const onObjectLiveTransform = (opt: { target?: FabricObject }) => {
      if (disposed || isApplyingRemoteRef.current || isApplyingHistoryRef.current || !opt.target) return;
      const serialized = serializeTargetObjects(opt.target);
      for (const item of serialized) {
        emitUpsertIfShared(item, true);
      }
    };

    const onTextEditingEntered = (opt: { target?: FabricObject }) => {
      if (disposed || isApplyingRemoteRef.current || isApplyingHistoryRef.current || !opt.target) return;
      const snap = serializeObject(opt.target);
      textBeforeEditMap.set(snap.id, snap);
    };

    const onTextChanged = (opt: { target?: FabricObject }) => {
      if (disposed || isApplyingRemoteRef.current || isApplyingHistoryRef.current || !opt.target) return;
      emitUpsertIfShared(serializeObject(opt.target), true);
    };

    const onTextEditingExited = (opt: { target?: FabricObject }) => {
      if (disposed || isApplyingRemoteRef.current || isApplyingHistoryRef.current || !opt.target) return;
      const after = serializeObject(opt.target);
      const before = textBeforeEditMap.get(after.id);
      textBeforeEditMap.delete(after.id);

      if (newlyCreatedTextId === after.id) {
        newlyCreatedTextId = null;
        if (historyRef.current.updateLatestCreate(after)) {
          emitHistoryStatus();
        }
      } else if (before && JSON.stringify(before) !== JSON.stringify(after)) {
        pushHistory({ type: 'modify', before: [before], after: [after] });
      }

      emitUpsertIfShared(after, false);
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

      const scenePt = canvas.getScenePoint(opt.e);
      if (isPointInBounds(scenePt, activeGameBoundsRef.current)) {
        return;
      }

      if (effectiveTool === 'eraser') {
        isErasing = true;
        erasedBatch = [];
        lastEraseScenePt = scenePt;
        eraseBetween(scenePt, scenePt);
        return;
      }

      if (effectiveTool === 'laser') {
        activeLaserStrokeId = crypto.randomUUID();
        lastLaserPt = scenePt;
        callbacksRef.current.onLaserPoint?.(
          activeLaserStrokeId,
          scenePt.x,
          scenePt.y,
          false,
        );
        return;
      }

      if (effectiveTool === 'emoji') {
        callbacksRef.current.onEmojiCanvasClick?.(scenePt.x, scenePt.y);
        return;
      }

      if (effectiveTool === 'select' || effectiveTool === 'pen' || effectiveTool === 'magic-pen') {
        return;
      }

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
        const id = ensureObjectId(textObj);
        ensureObjectOwner(textObj, clientIdRef.current);
        if (scratchpadModeRef.current) {
          applyScratchpadVisual(textObj, true);
        }
        applySpotlightToObject(textObj, spotlightClientIdRef.current);
        const initialSerialized = serializeObject(textObj);
        newlyCreatedTextId = id;
        pushHistory({ type: 'create', shapes: [initialSerialized] });
        canvas.add(textObj);
        canvas.setActiveObject(textObj);
        textObj.enterEditing();
        textObj.selectAll();
        canvas.requestRenderAll();
        syncScratchpadCount(canvas);
        emitUpsertIfShared(initialSerialized, false);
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
        ensureObjectOwner(draftShape, clientIdRef.current);
        if (scratchpadModeRef.current) {
          applyScratchpadVisual(draftShape, true);
        }
        applySpotlightToObject(draftShape, spotlightClientIdRef.current);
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
        callbacksRef.current.onViewportChange(readViewportTransform(canvas), true);
        return;
      }

      if (activeLaserStrokeId) {
        lastLaserPt = scenePt;
        callbacksRef.current.onLaserPoint?.(
          activeLaserStrokeId,
          scenePt.x,
          scenePt.y,
          false,
        );
        return;
      }

      if (isErasing && lastEraseScenePt) {
        eraseBetween(lastEraseScenePt, scenePt);
        lastEraseScenePt = scenePt;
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

      finishEraseDrag();
      finishLaserStroke();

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

      if (
        tooSmall ||
        doesObjectOverlapBounds(finished, activeGameBoundsRef.current)
      ) {
        canvas.remove(finished);
        canvas.requestRenderAll();
        return;
      }

      const serialized = serializeObject(finished);
      syncScratchpadCount(canvas);
      pushHistory({ type: 'create', shapes: [serialized] });
      emitUpsertIfShared(serialized, false);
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
      callbacksRef.current.onViewportChange(readViewportTransform(canvas), true);
    };

    canvas.on('path:created', onPathCreated as unknown as (e: unknown) => void);
    canvas.on('before:transform', onBeforeTransform as unknown as (e: unknown) => void);
    canvas.on('object:modified', onObjectModified);
    canvas.on('object:moving', onObjectLiveTransform);
    canvas.on('object:scaling', onObjectLiveTransform);
    canvas.on('object:rotating', onObjectLiveTransform);
    canvas.on('text:editing:entered', onTextEditingEntered as unknown as (e: unknown) => void);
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
        callbacksRef.current.onSpacePressedChange?.(true);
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
        removeObjectsWithHistory(selected);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' && isSpacePressedRef.current) {
        isSpacePressedRef.current = false;
        callbacksRef.current.onSpacePressedChange?.(false);
        syncToolToCanvas(
          canvas,
          activeToolRef.current,
          strokeColorRef.current,
          strokeWidthRef.current,
        );
      }
    };

    const onWindowMouseUp = () => {
      finishEraseDrag();
      finishLaserStroke();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('mouseup', onWindowMouseUp);

    return () => {
      disposed = true;
      resizeObserver.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('mouseup', onWindowMouseUp);
      fabricRef.current = null;
      void canvas.dispose();
    };
  }, [syncToolToCanvas, pushHistory, emitHistoryStatus, syncScratchpadCount]);

  // One-way imperative sync whenever React UI tool/color/strokeWidth changes
  useEffect(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    syncToolToCanvas(canvas, activeTool, strokeColor, strokeWidth);
  }, [activeTool, strokeColor, strokeWidth, syncToolToCanvas]);

  // Apply Author Spotlight dimming locally without mutating serialized opacity
  useEffect(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    canvas.forEachObject((obj) => applySpotlightToObject(obj, spotlightClientId));
    canvas.requestRenderAll();
  }, [spotlightClientId]);

  // Imperatively apply incoming WebSocket canvas messages without touching React state
  const applyRemoteMessage = useCallback(
    (message: ServerMessage) =>
      enqueueCanvasOp(async () => {
        const canvas = fabricRef.current;
        if (!canvas) return;

        const isSelect = activeToolRef.current === 'select' && !isSpacePressedRef.current;

        if (message.type === 'room:init') {
          isApplyingRemoteRef.current = true;
          try {
            const scratchObjs = canvas
              .getObjects()
              .filter((obj) => Boolean(obj.get('isScratchpad')));
            canvas.clear();
            if (message.shapes.length > 0) {
              const enlivened = await util.enlivenObjects<FabricObject>(
                message.shapes as Record<string, unknown>[],
              );
              if (fabricRef.current !== canvas) return;
              enlivened.forEach((obj, index) => {
                const rawShape = message.shapes[index];
                if (rawShape?.id) obj.set('id', rawShape.id);
                if (rawShape?.ownerId) obj.set('ownerId', rawShape.ownerId);
                obj.selectable = isSelect;
                obj.evented = isSelect;
                applySpotlightToObject(obj, spotlightClientIdRef.current);
                canvas.add(obj);
              });
            }
            scratchObjs.forEach((obj) => {
              obj.selectable = isSelect;
              obj.evented = isSelect;
              applySpotlightToObject(obj, spotlightClientIdRef.current);
              canvas.add(obj);
            });
            canvas.requestRenderAll();
            syncScratchpadCount(canvas);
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
          if (incoming.ownerId) {
            nextObj.set('ownerId', incoming.ownerId);
          }
          nextObj.selectable = isSelect;
          nextObj.evented = isSelect;
          applySpotlightToObject(nextObj, spotlightClientIdRef.current);

          isApplyingRemoteRef.current = true;
          try {
            const objects = canvas.getObjects();
            const existingIndex = objects.findIndex((o) => o.get('id') === incoming.id);
            if (existingIndex >= 0) {
              const existing = objects[existingIndex];
              if (existing instanceof IText && existing.isEditing) {
                return;
              }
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
            const toRemove = canvas
              .getObjects()
              .filter((obj) => idSet.has(obj.get('id') as string));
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
            const scratchObjs = canvas
              .getObjects()
              .filter((obj) => Boolean(obj.get('isScratchpad')));
            canvas.clear();
            scratchObjs.forEach((obj) => canvas.add(obj));
            canvas.requestRenderAll();
            syncScratchpadCount(canvas);
          } finally {
            isApplyingRemoteRef.current = false;
          }
          clearHistory();
        }
      }),
    [enqueueCanvasOp, clearHistory, syncScratchpadCount],
  );

  const applyShapesForHistory = useCallback(
    async (
      canvas: Canvas,
      shapes: SerializedFabricObject[],
      onlyIfExists: boolean,
    ): Promise<void> => {
      if (shapes.length === 0) return;
      const isSelect = activeToolRef.current === 'select' && !isSpacePressedRef.current;
      const enlivened = await util.enlivenObjects<FabricObject>(
        shapes as Record<string, unknown>[],
      );
      if (fabricRef.current !== canvas) return;

      const appliedShared: SerializedFabricObject[] = [];
      isApplyingHistoryRef.current = true;
      try {
        canvas.discardActiveObject();
        enlivened.forEach((obj, index) => {
          const src = shapes[index];
          if (!src) return;
          obj.set('id', src.id);
          if (src.ownerId) {
            obj.set('ownerId', src.ownerId);
          }
          if (src.isScratchpad) {
            applyScratchpadVisual(obj, true);
          }
          obj.selectable = isSelect;
          obj.evented = isSelect;
          applySpotlightToObject(obj, spotlightClientIdRef.current);

          const objects = canvas.getObjects();
          const existingIndex = objects.findIndex((o) => o.get('id') === src.id);
          if (onlyIfExists && existingIndex < 0) {
            return;
          }
          if (existingIndex >= 0) {
            canvas.remove(objects[existingIndex]);
            canvas.insertAt(existingIndex, obj);
          } else {
            canvas.add(obj);
          }
          obj.setCoords();
          const serialized = serializeObject(obj);
          if (!serialized.isScratchpad) {
            appliedShared.push(serialized);
          }
        });
        canvas.requestRenderAll();
        syncScratchpadCount(canvas);
      } finally {
        isApplyingHistoryRef.current = false;
      }

      for (const item of appliedShared) {
        callbacksRef.current.onShapeUpsert(item, false);
      }
    },
    [syncScratchpadCount],
  );

  const removeShapesForHistory = useCallback(
    (canvas: Canvas, ids: string[]) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      const removedSharedIds: string[] = [];
      let removedAny = false;
      isApplyingHistoryRef.current = true;
      try {
        canvas.discardActiveObject();
        const toRemove = canvas
          .getObjects()
          .filter((obj) => idSet.has(obj.get('id') as string));
        for (const obj of toRemove) {
          removedAny = true;
          if (!obj.get('isScratchpad')) {
            removedSharedIds.push(ensureObjectId(obj));
          }
          canvas.remove(obj);
        }
        if (removedAny) {
          canvas.requestRenderAll();
          syncScratchpadCount(canvas);
        }
      } finally {
        isApplyingHistoryRef.current = false;
      }

      if (removedSharedIds.length > 0) {
        callbacksRef.current.onShapeDelete(removedSharedIds);
      }
    },
    [syncScratchpadCount],
  );

  const undo = useCallback(
    () =>
      enqueueCanvasOp(async () => {
        const canvas = fabricRef.current;
        if (!canvas) return;
        const entry = historyRef.current.popUndo();
        if (!entry) return;
        emitHistoryStatus();

        if (entry.type === 'create') {
          removeShapesForHistory(
            canvas,
            entry.shapes.map((s) => s.id),
          );
        } else if (entry.type === 'delete') {
          await applyShapesForHistory(canvas, entry.shapes, false);
        } else if (entry.type === 'modify') {
          await applyShapesForHistory(canvas, entry.before, true);
        }
      }),
    [enqueueCanvasOp, emitHistoryStatus, applyShapesForHistory, removeShapesForHistory],
  );

  const redo = useCallback(
    () =>
      enqueueCanvasOp(async () => {
        const canvas = fabricRef.current;
        if (!canvas) return;
        const entry = historyRef.current.popRedo();
        if (!entry) return;
        emitHistoryStatus();

        if (entry.type === 'create') {
          await applyShapesForHistory(canvas, entry.shapes, false);
        } else if (entry.type === 'delete') {
          removeShapesForHistory(
            canvas,
            entry.shapes.map((s) => s.id),
          );
        } else if (entry.type === 'modify') {
          await applyShapesForHistory(canvas, entry.after, true);
        }
      }),
    [enqueueCanvasOp, emitHistoryStatus, applyShapesForHistory, removeShapesForHistory],
  );

  const keepRawMagicSnap = useCallback(
    (snappedId: string, rawShape: SerializedFabricObject) =>
      enqueueCanvasOp(async () => {
        const canvas = fabricRef.current;
        if (!canvas) return;
        const isSelect = activeToolRef.current === 'select' && !isSpacePressedRef.current;
        const enlivened = await util.enlivenObjects<FabricObject>([
          rawShape as Record<string, unknown>,
        ]);
        if (fabricRef.current !== canvas) return;
        const rawObj = enlivened[0];
        if (!rawObj) return;

        rawObj.set('id', rawShape.id);
        if (rawShape.ownerId) {
          rawObj.set('ownerId', rawShape.ownerId);
        }
        if (rawShape.isScratchpad) {
          applyScratchpadVisual(rawObj, true);
        }
        rawObj.selectable = isSelect;
        rawObj.evented = isSelect;
        applySpotlightToObject(rawObj, spotlightClientIdRef.current);

        let replaced = false;
        isApplyingHistoryRef.current = true;
        try {
          canvas.discardActiveObject();
          const objects = canvas.getObjects();
          const idx = objects.findIndex((o) => o.get('id') === snappedId);
          if (idx >= 0) {
            canvas.remove(objects[idx]);
            canvas.insertAt(idx, rawObj);
            replaced = true;
          } else {
            canvas.add(rawObj);
          }
          rawObj.setCoords();
          canvas.requestRenderAll();
          syncScratchpadCount(canvas);
        } finally {
          isApplyingHistoryRef.current = false;
        }

        const serialized = serializeObject(rawObj);
        if (!historyRef.current.replaceLatestCreate(snappedId, serialized)) {
          pushHistory({ type: 'create', shapes: [serialized] });
        } else {
          emitHistoryStatus();
        }

        if (!serialized.isScratchpad) {
          if (replaced) {
            callbacksRef.current.onShapeDelete([snappedId]);
          }
          callbacksRef.current.onShapeUpsert(serialized, false);
        }
      }),
    [enqueueCanvasOp, pushHistory, emitHistoryStatus, syncScratchpadCount],
  );

  const publishScratchpad = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const drafts = canvas
      .getObjects()
      .filter((obj) => Boolean(obj.get('isScratchpad')));
    if (drafts.length === 0) return;

    const published: SerializedFabricObject[] = [];
    for (const obj of drafts) {
      applyScratchpadVisual(obj, false);
      ensureObjectOwner(obj, clientIdRef.current);
      const serialized = serializeObject(obj);
      published.push(serialized);
    }
    canvas.requestRenderAll();
    syncScratchpadCount(canvas);
    pushHistory({ type: 'create', shapes: published });
    for (const shape of published) {
      callbacksRef.current.onShapeUpsert(shape, false);
    }
  }, [pushHistory, syncScratchpadCount]);

  const discardScratchpad = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const drafts = canvas
      .getObjects()
      .filter((obj) => Boolean(obj.get('isScratchpad')));
    if (drafts.length === 0) return;
    canvas.discardActiveObject();
    drafts.forEach((obj) => canvas.remove(obj));
    canvas.requestRenderAll();
    syncScratchpadCount(canvas);
  }, [syncScratchpadCount]);

  const applyRemoteViewport = useCallback(
    (zoom: number, panX: number, panY: number) => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      const clampedZoom = Math.min(4, Math.max(0.2, zoom));
      canvas.setViewportTransform([clampedZoom, 0, 0, clampedZoom, panX, panY]);
      canvas.requestRenderAll();
      callbacksRef.current.onZoomChange(Math.round(clampedZoom * 100));
      callbacksRef.current.onViewportChange(
        { zoom: clampedZoom, panX, panY },
        false,
      );
    },
    [],
  );

  const getViewportCenterWorld = useCallback((): { x: number; y: number } => {
    const canvas = fabricRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const pt = util.transformPoint(
      new Point(canvas.getWidth() / 2, canvas.getHeight() / 2),
      util.invertTransform(canvas.viewportTransform),
    );
    return { x: pt.x, y: pt.y };
  }, []);

  const zoomBy = useCallback((factor: number) => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const center = new Point(canvas.getWidth() / 2, canvas.getHeight() / 2);
    const nextZoom = Math.min(4, Math.max(0.2, canvas.getZoom() * factor));
    canvas.zoomToPoint(center, nextZoom);
    callbacksRef.current.onZoomChange(Math.round(nextZoom * 100));
    callbacksRef.current.onViewportChange(readViewportTransform(canvas), true);
  }, []);

  const resetView = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    canvas.setViewportTransform([1, 0, 0, 1, 0, 0]);
    canvas.requestRenderAll();
    callbacksRef.current.onZoomChange(100);
    callbacksRef.current.onViewportChange({ zoom: 1, panX: 0, panY: 0 }, true);
  }, []);

  const clearBoard = useCallback(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    const scratchObjs = canvas
      .getObjects()
      .filter((obj) => Boolean(obj.get('isScratchpad')));
    canvas.clear();
    scratchObjs.forEach((obj) => canvas.add(obj));
    canvas.requestRenderAll();
    syncScratchpadCount(canvas);
    clearHistory();
    callbacksRef.current.onBoardClear();
  }, [clearHistory, syncScratchpadCount]);

  const isEditingText = useCallback((): boolean => {
    const canvas = fabricRef.current;
    if (!canvas) return false;
    const activeObj = canvas.getActiveObject();
    return activeObj instanceof IText && activeObj.isEditing;
  }, []);

  const worldToScreen = useCallback((wx: number, wy: number): { x: number; y: number } => {
    const canvas = fabricRef.current;
    if (!canvas) return { x: wx, y: wy };
    const pt = util.transformPoint(new Point(wx, wy), canvas.viewportTransform);
    return { x: pt.x, y: pt.y };
  }, []);

  const zoomAtClientPoint = useCallback(
    (clientX: number, clientY: number, deltaY: number) => {
      const canvas = fabricRef.current;
      const el = canvasElRef.current;
      if (!canvas || !el) return;
      const rect = el.getBoundingClientRect();
      const offsetX = clientX - rect.left;
      const offsetY = clientY - rect.top;
      let zoom = canvas.getZoom();
      zoom *= 0.999 ** deltaY;
      zoom = Math.min(4, Math.max(0.2, zoom));
      canvas.zoomToPoint(new Point(offsetX, offsetY), zoom);
      callbacksRef.current.onZoomChange(Math.round(zoom * 100));
      callbacksRef.current.onViewportChange(readViewportTransform(canvas), true);
    },
    [],
  );

  const emitCursorAtClientPoint = useCallback(
    (clientX: number, clientY: number) => {
      const canvas = fabricRef.current;
      const el = canvasElRef.current;
      if (!canvas || !el) return;
      const rect = el.getBoundingClientRect();
      const pt = util.transformPoint(
        new Point(clientX - rect.left, clientY - rect.top),
        util.invertTransform(canvas.viewportTransform),
      );
      callbacksRef.current.onCursorMove(pt.x, pt.y);
    },
    [],
  );

  return {
    containerRef,
    canvasElRef,
    applyRemoteMessage,
    undo,
    redo,
    keepRawMagicSnap,
    publishScratchpad,
    discardScratchpad,
    applyRemoteViewport,
    getViewportCenterWorld,
    isEditingText,
    zoomBy,
    zoomAtClientPoint,
    emitCursorAtClientPoint,
    resetView,
    clearBoard,
    worldToScreen,
  };
}
