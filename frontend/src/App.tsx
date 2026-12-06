import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ConnectionBadge } from './components/ConnectionBadge';
import { NamePromptModal } from './components/NamePromptModal';
import { RemoteCursors } from './components/RemoteCursors';
import { Toolbar } from './components/Toolbar';
import { useFabricCanvas } from './hooks/useFabricCanvas';
import { useWhiteboardSocket } from './hooks/useWhiteboardSocket';
import { SerializedFabricObject, ToolType } from './types/protocol';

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
  const [strokeColor, setStrokeColor] = useState<string>('#1e293b');
  const [strokeWidth, setStrokeWidth] = useState<number>(4);
  const [zoomPercent, setZoomPercent] = useState<number>(100);
  const [viewportVersion, setViewportVersion] = useState<number>(0);
  const [displayName, setDisplayName] = useState<string>(
    () => sessionStorage.getItem('wb_display_name')?.trim() ?? '',
  );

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
  }>({
    sendShapeUpsert: () => {},
    sendShapeDelete: () => {},
    sendBoardClear: () => {},
    sendCursorMove: () => {},
  });

  const handleViewportChange = useCallback(() => {
    setViewportVersion((v) => v + 1);
  }, []);

  const {
    containerRef,
    canvasElRef,
    applyRemoteMessage,
    zoomBy,
    resetView,
    deleteSelected,
    clearBoard,
    worldToScreen,
  } = useFabricCanvas({
    activeTool,
    strokeColor,
    strokeWidth,
    onShapeUpsert: (shape, throttle) =>
      socketSendersRef.current.sendShapeUpsert(shape, throttle),
    onShapeDelete: (ids) => socketSendersRef.current.sendShapeDelete(ids),
    onBoardClear: () => socketSendersRef.current.sendBoardClear(),
    onCursorMove: (x, y) => socketSendersRef.current.sendCursorMove(x, y),
    onZoomChange: setZoomPercent,
    onViewportChange: handleViewportChange,
    onRequestToolChange: setActiveTool,
  });

  const {
    connectionStatus,
    peers,
    remoteCursors,
    sendShapeUpsert,
    sendShapeDelete,
    sendBoardClear,
    sendCursorMove,
  } = useWhiteboardSocket({
    roomId,
    clientId: identity.clientId,
    displayName,
    clientColor: identity.clientColor,
    enabled: hasJoined,
    onCanvasMessage: applyRemoteMessage,
  });

  socketSendersRef.current = {
    sendShapeUpsert,
    sendShapeDelete,
    sendBoardClear,
    sendCursorMove,
  };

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
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const keyMap: Record<string, ToolType> = {
        v: 'select',
        h: 'pan',
        p: 'pen',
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
  }, []);

  return (
    <div className="whiteboard-app">
      <div ref={containerRef} className="board-stage">
        <canvas ref={canvasElRef} />
      </div>

      <RemoteCursors
        cursors={remoteCursors}
        worldToScreen={worldToScreen}
        viewportVersion={viewportVersion}
      />

      <ConnectionBadge
        roomId={roomId}
        displayName={displayName || 'Guest'}
        clientColor={identity.clientColor}
        status={connectionStatus}
        peers={peers}
        onCreateNewRoom={handleCreateNewRoom}
      />

      <Toolbar
        activeTool={activeTool}
        strokeColor={strokeColor}
        strokeWidth={strokeWidth}
        zoomPercent={zoomPercent}
        onSelectTool={setActiveTool}
        onSelectColor={setStrokeColor}
        onSelectWidth={setStrokeWidth}
        onZoomIn={() => zoomBy(1.15)}
        onZoomOut={() => zoomBy(1 / 1.15)}
        onResetView={resetView}
        onDeleteSelected={deleteSelected}
        onClearBoard={clearBoard}
      />

      <div className="hint-pill">
        Scroll to zoom · Hold <kbd>Space</kbd> + drag to pan · <kbd>Del</kbd> to delete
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
