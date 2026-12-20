import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ConnectionBadge } from './components/ConnectionBadge';
import { GameOutcomeOverlay } from './components/GameOutcomeOverlay';
import { GameOverlay, getGameBounds } from './components/GameOverlay';
import { LaserOverlay } from './components/LaserOverlay';
import { NamePromptModal } from './components/NamePromptModal';
import { ReactionOverlay } from './components/ReactionOverlay';
import { RemoteCursors } from './components/RemoteCursors';
import { Toolbar } from './components/Toolbar';
import { HistoryStatus } from './hooks/history';
import { MagicSnapNotice, useFabricCanvas } from './hooks/useFabricCanvas';
import { useWhiteboardSocket } from './hooks/useWhiteboardSocket';
import {
  CANVAS_SHADES,
  CanvasOptions,
  DEFAULT_CANVAS_OPTIONS,
  ViewportTransformState,
  getCanvasShadePreset,
} from './types/canvasOptions';
import {
  EraserScope,
  FloatingReaction,
  GameType,
  LaserTrail,
  SerializedFabricObject,
  ServerMessage,
  ToolType,
  WorldRectBounds,
} from './types/protocol';

const CANVAS_OPTIONS_STORAGE_KEY = 'wb_canvas_options';

function loadCanvasOptions(): CanvasOptions {
  try {
    const raw = localStorage.getItem(CANVAS_OPTIONS_STORAGE_KEY);
    if (!raw) return DEFAULT_CANVAS_OPTIONS;
    const parsed = JSON.parse(raw) as Partial<CanvasOptions>;
    const validShade = CANVAS_SHADES.some((s) => s.id === parsed.shadeId);
    const validPattern =
      parsed.pattern === 'none' ||
      parsed.pattern === 'dots' ||
      parsed.pattern === 'grid';
    return {
      shadeId: validShade ? parsed.shadeId! : DEFAULT_CANVAS_OPTIONS.shadeId,
      pattern: validPattern ? parsed.pattern! : DEFAULT_CANVAS_OPTIONS.pattern,
      negative: typeof parsed.negative === 'boolean' ? parsed.negative : false,
    };
  } catch {
    return DEFAULT_CANVAS_OPTIONS;
  }
}

const USER_COLORS = [
  '#ef4444',
  '#f59e0b',
  '#10b981',
  '#3b82f6',
  '#8b5cf6',
  '#ec4899',
  '#0ea5e9',
];

function getOrCreateTabIdentity() {
  let clientId = sessionStorage.getItem('wb_client_id');
  if (!clientId) {
    clientId = crypto.randomUUID();
    sessionStorage.setItem('wb_client_id', clientId);
  }

  let clientColor = sessionStorage.getItem('wb_client_color');
  if (!clientColor) {
    clientColor = USER_COLORS[Math.floor(Math.random() * USER_COLORS.length)];
    sessionStorage.setItem('wb_client_color', clientColor);
  }

  return { clientId, clientColor };
}

function normalizeRoomId(raw: string | null | undefined): string {
  const cleaned = raw
    ?.trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return cleaned && cleaned.length > 0 ? cleaned : 'default';
}

function generateRoomId(): string {
  return `room-${crypto.randomUUID().slice(0, 6)}`;
}

function syncRoomInUrl(roomId: string): void {
  const url = new URL(window.location.href);
  url.searchParams.set('room', roomId);
  window.history.replaceState(null, '', url.toString());
}

function getRoomIdFromUrl(): string {
  const params = new URLSearchParams(window.location.search);
  return normalizeRoomId(params.get('room'));
}

export function App() {
  // Lightweight UI state only — Fabric owns all canvas objects and render loop
  const [activeTool, setActiveTool] = useState<ToolType>('pen');
  const [eraserScope, setEraserScope] = useState<EraserScope>('own');
  const [selectedEmoji, setSelectedEmoji] = useState<string>('👍');
  const [scratchpadMode, setScratchpadMode] = useState<boolean>(false);
  const [scratchpadCount, setScratchpadCount] = useState<number>(0);
  const [magicSnapNotice, setMagicSnapNotice] = useState<MagicSnapNotice | null>(null);
  const [spotlightClientId, setSpotlightClientId] = useState<string | null>(null);
  const [followingClientId, setFollowingClientId] = useState<string | null>(null);
  const [summonNotice, setSummonNotice] = useState<string | null>(null);
  const [reactions, setReactions] = useState<FloatingReaction[]>([]);
  const [laserSignal, setLaserSignal] = useState<number>(0);
  const [isSpacePressed, setIsSpacePressed] = useState<boolean>(false);
  const [activeGameBounds, setActiveGameBounds] = useState<WorldRectBounds | null>(null);
  const laserTrailsRef = useRef<Record<string, LaserTrail>>({});
  const magicSnapTimerRef = useRef<number | null>(null);
  const summonTimerRef = useRef<number | null>(null);
  const [strokeColor, setStrokeColor] = useState<string>('#1e293b');
  const [strokeWidth, setStrokeWidth] = useState<number>(4);
  const [zoomPercent, setZoomPercent] = useState<number>(100);
  const [viewportVersion, setViewportVersion] = useState<number>(0);
  const [viewportTransform, setViewportTransform] = useState<ViewportTransformState>({
    zoom: 1,
    panX: 0,
    panY: 0,
  });
  const [canvasOptions, setCanvasOptions] = useState<CanvasOptions>(loadCanvasOptions);
  const [historyStatus, setHistoryStatus] = useState<HistoryStatus>({
    canUndo: false,
    canRedo: false,
  });
  const [displayName, setDisplayName] = useState<string>(
    () => sessionStorage.getItem('wb_display_name')?.trim() ?? '',
  );

  useEffect(() => {
    try {
      localStorage.setItem(
        CANVAS_OPTIONS_STORAGE_KEY,
        JSON.stringify(canvasOptions),
      );
    } catch {
      // Ignore storage quota/privacy errors
    }
  }, [canvasOptions]);

  const identity = useMemo(() => getOrCreateTabIdentity(), []);
  const [roomId, setRoomId] = useState<string>(() => getRoomIdFromUrl());
  const hasJoined = displayName.length > 0;

  const handleJoinWithName = useCallback((name: string, nextRoom: string) => {
    const cleanName = name.trim().slice(0, 32);
    if (!cleanName) return;
    const cleanRoom = normalizeRoomId(nextRoom);
    sessionStorage.setItem('wb_display_name', cleanName);
    syncRoomInUrl(cleanRoom);
    setRoomId(cleanRoom);
    setDisplayName(cleanName);
  }, []);

  const handleCreateNewRoom = useCallback(() => {
    const nextRoom = generateRoomId();
    syncRoomInUrl(nextRoom);
    setRoomId(nextRoom);
  }, []);

  // Ref bridge so useFabricCanvas mounts first while calling socket senders cleanly
  const socketSendersRef = useRef<{
    sendShapeUpsert: (shape: SerializedFabricObject, throttle?: boolean) => void;
    sendShapeDelete: (ids: string[]) => void;
    sendBoardClear: () => void;
    sendCursorMove: (x: number, y: number) => void;
    sendLaserPoint: (strokeId: string, x: number, y: number, ended: boolean) => void;
    sendReactionPop: (emoji: string, x: number, y: number) => void;
    sendViewportSync: (
      zoom: number,
      panX: number,
      panY: number,
      mode: 'live' | 'summon',
    ) => void;
    sendRoomPolicy: (allowAllEraser: boolean) => void;
  }>({
    sendShapeUpsert: () => {},
    sendShapeDelete: () => {},
    sendBoardClear: () => {},
    sendCursorMove: () => {},
    sendLaserPoint: () => {},
    sendReactionPop: () => {},
    sendViewportSync: () => {},
    sendRoomPolicy: () => {},
  });

  const allowAllEraserRef = useRef<boolean>(false);

  const followingClientIdRef = useRef(followingClientId);
  followingClientIdRef.current = followingClientId;

  const appendLaserSample = useCallback(
    (strokeId: string, color: string, x: number, y: number, ended: boolean) => {
      const now = performance.now();
      const existing = laserTrailsRef.current[strokeId];
      if (existing) {
        existing.points.push({ x, y, createdAt: now });
      } else {
        laserTrailsRef.current[strokeId] = {
          strokeId,
          color,
          points: [{ x, y, createdAt: now }],
        };
      }
      if (ended && existing && existing.points.length === 0) {
        delete laserTrailsRef.current[strokeId];
      }
      setLaserSignal((s) => s + 1);
    },
    [],
  );

  const spawnFloatingReaction = useCallback(
    (
      emoji: string,
      x: number,
      y: number,
      senderId: string,
      name: string,
      color: string,
    ) => {
      const id = crypto.randomUUID();
      setReactions((prev) => [
        ...prev.slice(-24),
        { id, emoji, x, y, senderId, name, color, createdAt: performance.now() },
      ]);
      window.setTimeout(() => {
        setReactions((prev) => prev.filter((r) => r.id !== id));
      }, 1800);
    },
    [],
  );

  const handleViewportChange = useCallback(
    (vp: ViewportTransformState, isManual: boolean) => {
      setViewportTransform(vp);
      setViewportVersion((v) => v + 1);
      if (isManual) {
        if (followingClientIdRef.current) {
          setFollowingClientId(null);
        }
        socketSendersRef.current.sendViewportSync(
          vp.zoom,
          vp.panX,
          vp.panY,
          'live',
        );
      }
    },
    [],
  );

  const handleMagicSnap = useCallback((notice: MagicSnapNotice) => {
    setMagicSnapNotice(notice);
    if (magicSnapTimerRef.current !== null) {
      window.clearTimeout(magicSnapTimerRef.current);
    }
    magicSnapTimerRef.current = window.setTimeout(() => {
      setMagicSnapNotice(null);
    }, 4500);
  }, []);

  const {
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
  } = useFabricCanvas({
    roomId,
    clientId: identity.clientId,
    activeTool,
    eraserScope,
    allowAllEraser: allowAllEraserRef.current,
    strokeColor,
    strokeWidth,
    spotlightClientId,
    scratchpadMode,
    activeGameBounds,
    onShapeUpsert: (shape, throttle) =>
      socketSendersRef.current.sendShapeUpsert(shape, throttle),
    onShapeDelete: (ids) => socketSendersRef.current.sendShapeDelete(ids),
    onBoardClear: () => socketSendersRef.current.sendBoardClear(),
    onCursorMove: (x, y) => socketSendersRef.current.sendCursorMove(x, y),
    onLaserPoint: (strokeId, x, y, ended) => {
      appendLaserSample(strokeId, '#ff1744', x, y, ended);
      socketSendersRef.current.sendLaserPoint(strokeId, x, y, ended);
    },
    onEmojiCanvasClick: (x, y) => {
      spawnFloatingReaction(
        selectedEmoji,
        x,
        y,
        identity.clientId,
        displayName || 'You',
        identity.clientColor,
      );
      socketSendersRef.current.sendReactionPop(selectedEmoji, x, y);
    },
    onMagicSnap: handleMagicSnap,
    onScratchpadCountChange: setScratchpadCount,
    onZoomChange: setZoomPercent,
    onViewportChange: handleViewportChange,
    onRequestToolChange: setActiveTool,
    onSpacePressedChange: setIsSpacePressed,
    onHistoryStatusChange: setHistoryStatus,
  });

  const handleRemoteLaserPoint = useCallback(
    (msg: Extract<ServerMessage, { type: 'laser:point' }>) => {
      appendLaserSample(msg.strokeId, msg.color, msg.x, msg.y, msg.ended);
    },
    [appendLaserSample],
  );

  const handleRemoteReactionPop = useCallback(
    (msg: Extract<ServerMessage, { type: 'reaction:pop' }>) => {
      spawnFloatingReaction(
        msg.emoji,
        msg.x,
        msg.y,
        msg.senderId,
        msg.name,
        msg.color,
      );
    },
    [spawnFloatingReaction],
  );

  const handleRemoteViewportSync = useCallback(
    (msg: Extract<ServerMessage, { type: 'viewport:sync' }>) => {
      if (msg.mode === 'summon') {
        applyRemoteViewport(msg.zoom, msg.panX, msg.panY);
        setSummonNotice(`Jumped to ${msg.name}'s view`);
        if (summonTimerRef.current !== null) {
          window.clearTimeout(summonTimerRef.current);
        }
        summonTimerRef.current = window.setTimeout(() => {
          setSummonNotice(null);
        }, 2500);
        return;
      }
      if (followingClientIdRef.current === msg.senderId) {
        applyRemoteViewport(msg.zoom, msg.panX, msg.panY);
      }
    },
    [applyRemoteViewport],
  );

  const {
    connectionStatus,
    peers,
    adminClientId,
    allowAllEraser,
    gameState,
    remoteCursors,
    sendShapeUpsert,
    sendShapeDelete,
    sendBoardClear,
    sendCursorMove,
    sendLaserPoint,
    sendReactionPop,
    sendViewportSync,
    sendRoomPolicy,
    sendGameStart,
    sendGameMove,
    sendBattleshipsAction,
    sendGameDiscard,
  } = useWhiteboardSocket({
    roomId,
    clientId: identity.clientId,
    displayName,
    clientColor: identity.clientColor,
    enabled: hasJoined,
    onCanvasMessage: applyRemoteMessage,
    onLaserPoint: handleRemoteLaserPoint,
    onReactionPop: handleRemoteReactionPop,
    onViewportSync: handleRemoteViewportSync,
  });

  allowAllEraserRef.current = allowAllEraser;

  useEffect(() => {
    setActiveGameBounds(getGameBounds(gameState));
  }, [gameState]);

  useEffect(() => {
    if (!allowAllEraser) {
      setEraserScope('own');
    }
  }, [allowAllEraser]);

  socketSendersRef.current = {
    sendShapeUpsert,
    sendShapeDelete,
    sendBoardClear,
    sendCursorMove,
    sendLaserPoint,
    sendReactionPop,
    sendViewportSync,
    sendRoomPolicy,
  };

  // Clear Spotlight / Follow if target peer leaves or room changes
  useEffect(() => {
    if (
      followingClientId &&
      !peers.some((p) => p.clientId === followingClientId)
    ) {
      setFollowingClientId(null);
    }
    if (
      spotlightClientId &&
      spotlightClientId !== identity.clientId &&
      !peers.some((p) => p.clientId === spotlightClientId)
    ) {
      setSpotlightClientId(null);
    }
  }, [peers, followingClientId, spotlightClientId, identity.clientId]);

  useEffect(() => {
    setFollowingClientId(null);
    setSpotlightClientId(null);
    setMagicSnapNotice(null);
    laserTrailsRef.current = {};
    setLaserSignal((s) => s + 1);
  }, [roomId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        if (isEditingText()) return;
        const key = e.key.toLowerCase();
        if (key === 'z' && !e.shiftKey) {
          e.preventDefault();
          void undo();
          return;
        }
        if ((key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey)) {
          e.preventDefault();
          void redo();
          return;
        }
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const keyMap: Record<string, ToolType> = {
        v: 'select',
        h: 'pan',
        p: 'pen',
        m: 'magic-pen',
        e: 'eraser',
        x: 'laser',
        r: 'rect',
        o: 'ellipse',
        l: 'line',
        t: 'text',
      };
      const nextTool = keyMap[e.key.toLowerCase()];
      if (nextTool) {
        setActiveTool(nextTool);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undo, redo, isEditingText]);

  const stageStyle = useMemo(() => {
    const shade = getCanvasShadePreset(canvasOptions.shadeId);
    const step = 24 * viewportTransform.zoom;
    let backgroundImage = 'none';
    if (canvasOptions.pattern === 'dots') {
      const dotRadius = Math.max(0.75, Math.min(2, 1.25 * viewportTransform.zoom));
      backgroundImage = `radial-gradient(circle, ${shade.patternColor} ${dotRadius}px, transparent ${dotRadius}px)`;
    } else if (canvasOptions.pattern === 'grid') {
      backgroundImage = `linear-gradient(to right, ${shade.patternColor} 1px, transparent 1px), linear-gradient(to bottom, ${shade.patternColor} 1px, transparent 1px)`;
    }

    return {
      backgroundColor: shade.bg,
      backgroundImage,
      backgroundSize: `${step}px ${step}px`,
      backgroundPosition: `${viewportTransform.panX}px ${viewportTransform.panY}px`,
    };
  }, [canvasOptions.shadeId, canvasOptions.pattern, viewportTransform]);

  const spotlightName = useMemo(() => {
    if (!spotlightClientId) return null;
    if (spotlightClientId === identity.clientId) return `${displayName || 'You'} (You)`;
    return peers.find((p) => p.clientId === spotlightClientId)?.name ?? 'Peer';
  }, [spotlightClientId, identity.clientId, displayName, peers]);

  const followingName = useMemo(() => {
    if (!followingClientId) return null;
    return peers.find((p) => p.clientId === followingClientId)?.name ?? 'Peer';
  }, [followingClientId, peers]);

  const handleToggleSpotlight = useCallback((clientId: string) => {
    setSpotlightClientId((prev) => (prev === clientId ? null : clientId));
  }, []);

  const handleToggleFollow = useCallback((clientId: string) => {
    setFollowingClientId((prev) => (prev === clientId ? null : clientId));
  }, []);

  const handleSummonPeers = useCallback(() => {
    sendViewportSync(
      viewportTransform.zoom,
      viewportTransform.panX,
      viewportTransform.panY,
      'summon',
    );
  }, [sendViewportSync, viewportTransform]);

  const handleTriggerEmoji = useCallback(
    (emoji: string) => {
      setSelectedEmoji(emoji);
      const center = getViewportCenterWorld();
      spawnFloatingReaction(
        emoji,
        center.x,
        center.y,
        identity.clientId,
        displayName || 'You',
        identity.clientColor,
      );
      sendReactionPop(emoji, center.x, center.y);
    },
    [
      getViewportCenterWorld,
      spawnFloatingReaction,
      identity.clientId,
      identity.clientColor,
      displayName,
      sendReactionPop,
    ],
  );

  const handleKeepRawMagicSnap = useCallback(() => {
    if (!magicSnapNotice) return;
    void keepRawMagicSnap(magicSnapNotice.snappedId, magicSnapNotice.rawShape);
    setMagicSnapNotice(null);
  }, [magicSnapNotice, keepRawMagicSnap]);

  const handleStartGame = useCallback(
    (gameType: GameType) => {
      const center = getViewportCenterWorld();
      sendGameStart(gameType, center.x, center.y);
    },
    [getViewportCenterWorld, sendGameStart],
  );

  const isRoomAdmin = adminClientId === identity.clientId;

  return (
    <div className="whiteboard-app">
      <div
        ref={containerRef}
        className={`board-stage ${canvasOptions.negative ? 'negative' : ''}`}
        style={stageStyle}
      >
        <canvas ref={canvasElRef} />
      </div>

      <GameOverlay
        game={gameState}
        selfClientId={identity.clientId}
        isPanning={activeTool === 'pan' || isSpacePressed}
        zoom={viewportTransform.zoom}
        viewportVersion={viewportVersion}
        worldToScreen={worldToScreen}
        onCellClick={sendGameMove}
        onBattleshipsAction={sendBattleshipsAction}
        onWheelZoom={zoomAtClientPoint}
        onPointerMoveClient={emitCursorAtClientPoint}
      />

      <GameOutcomeOverlay
        game={gameState}
        selfClientId={identity.clientId}
      />

      <LaserOverlay
        trailsRef={laserTrailsRef}
        activeSignal={laserSignal}
        worldToScreen={worldToScreen}
      />

      <ReactionOverlay
        reactions={reactions}
        worldToScreen={worldToScreen}
        viewportVersion={viewportVersion}
      />

      <RemoteCursors
        cursors={remoteCursors}
        worldToScreen={worldToScreen}
        viewportVersion={viewportVersion}
      />

      <ConnectionBadge
        roomId={roomId}
        selfClientId={identity.clientId}
        adminClientId={adminClientId}
        allowAllEraser={allowAllEraser}
        displayName={displayName || 'Guest'}
        clientColor={identity.clientColor}
        status={connectionStatus}
        peers={peers}
        spotlightClientId={spotlightClientId}
        followingClientId={followingClientId}
        onToggleAllowAllEraser={() => {
          if (adminClientId === identity.clientId) {
            sendRoomPolicy(!allowAllEraser);
          }
        }}
        onToggleSpotlight={handleToggleSpotlight}
        onToggleFollow={handleToggleFollow}
        onSummonPeers={handleSummonPeers}
        onCreateNewRoom={handleCreateNewRoom}
      />

      <Toolbar
        activeTool={activeTool}
        eraserScope={eraserScope}
        allowAllEraser={allowAllEraser}
        selectedEmoji={selectedEmoji}
        scratchpadMode={scratchpadMode}
        scratchpadCount={scratchpadCount}
        magicSnapNotice={magicSnapNotice}
        strokeColor={strokeColor}
        strokeWidth={strokeWidth}
        zoomPercent={zoomPercent}
        canUndo={historyStatus.canUndo}
        canRedo={historyStatus.canRedo}
        hasActiveGame={Boolean(gameState)}
        isRoomAdmin={isRoomAdmin}
        canvasOptions={canvasOptions}
        onSelectTool={setActiveTool}
        onSelectEraserScope={setEraserScope}
        onTriggerEmoji={handleTriggerEmoji}
        onStartGame={handleStartGame}
        onDiscardGame={sendGameDiscard}
        onToggleScratchpadMode={() => setScratchpadMode((prev) => !prev)}
        onPublishScratchpad={() => {
          publishScratchpad();
          setScratchpadMode(false);
        }}
        onDiscardScratchpad={discardScratchpad}
        onKeepRawMagicSnap={handleKeepRawMagicSnap}
        onSelectColor={setStrokeColor}
        onSelectWidth={setStrokeWidth}
        onChangeCanvasOptions={setCanvasOptions}
        onUndo={() => void undo()}
        onRedo={() => void redo()}
        onZoomIn={() => zoomBy(1.15)}
        onZoomOut={() => zoomBy(1 / 1.15)}
        onResetView={resetView}
        onClearBoard={clearBoard}
      />

      <div className="top-left-stack">
        <div className="hint-pill">
          Scroll to zoom · Hold <kbd>Space</kbd> + drag to pan · <kbd>Del</kbd> to delete
        </div>

        {spotlightName && (
          <div className="status-banner spotlight-banner">
            <span>Spotlighting <strong>{spotlightName}</strong></span>
            <button
              type="button"
              className="banner-clear-btn"
              onClick={() => setSpotlightClientId(null)}
            >
              Clear
            </button>
          </div>
        )}

        {followingName && (
          <div className="status-banner follow-banner">
            <span>Following <strong>{followingName}</strong></span>
            <button
              type="button"
              className="banner-clear-btn"
              onClick={() => setFollowingClientId(null)}
            >
              Stop
            </button>
          </div>
        )}

        {summonNotice && (
          <div className="status-banner summon-banner">
            <span>{summonNotice}</span>
          </div>
        )}
      </div>

      {!hasJoined && (
        <NamePromptModal
          initialRoomId={roomId}
          accentColor={identity.clientColor}
          onGenerateRoomId={generateRoomId}
          onJoin={handleJoinWithName}
        />
      )}
    </div>
  );
}
