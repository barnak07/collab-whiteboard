import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ClientMessage,
  ConnectionStatus,
  PeerInfo,
  RemoteCursor,
  SerializedFabricObject,
  ServerMessage,
} from '../types/protocol';

interface UseWhiteboardSocketOptions {
  roomId: string;
  clientId: string;
  displayName: string;
  clientColor: string;
  enabled?: boolean;
  onCanvasMessage: (message: ServerMessage) => void;
}

const CURSOR_THROTTLE_MS = 40;
const SHAPE_MOVE_THROTTLE_MS = 50;

function resolveWsBaseUrl(): string {
  const configured = import.meta.env.VITE_WS_URL?.trim();
  if (configured) {
    const cleaned = configured.replace(/\/+$/, '');
    if (cleaned.startsWith('https://')) {
      return `wss://${cleaned.slice('https://'.length)}`;
    }
    if (cleaned.startsWith('http://')) {
      return `ws://${cleaned.slice('http://'.length)}`;
    }
    return cleaned;
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}`;
}

export function useWhiteboardSocket({
  roomId,
  clientId,
  displayName,
  clientColor,
  enabled = true,
  onCanvasMessage,
}: UseWhiteboardSocketOptions) {
  const [connectionStatus, setConnectionStatus] =
    useState<ConnectionStatus>('connecting');
  const [peers, setPeers] = useState<PeerInfo[]>([]);
  const [remoteCursors, setRemoteCursors] = useState<
    Record<string, RemoteCursor>
  >({});

  const wsRef = useRef<WebSocket | null>(null);
  const onCanvasMessageRef = useRef(onCanvasMessage);
  onCanvasMessageRef.current = onCanvasMessage;

  const lastCursorSentAtRef = useRef(0);
  const lastShapeMoveSentAtRef = useRef<Record<string, number>>({});

  useEffect(() => {
    if (!enabled) {
      setConnectionStatus('disconnected');
      return;
    }

    let closedByCleanup = false;
    let reconnectTimer: number | null = null;
    let attempt = 0;

    const connect = () => {
      if (closedByCleanup) return;
      setConnectionStatus('connecting');

      const params = new URLSearchParams({
        client_id: clientId,
        name: displayName,
        color: clientColor,
      });
      const wsUrl = `${resolveWsBaseUrl()}/ws/${encodeURIComponent(roomId)}?${params.toString()}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (closedByCleanup) {
          ws.close();
          return;
        }
        attempt = 0;
        setConnectionStatus('connected');
      };

      ws.onmessage = (event: MessageEvent<string>) => {
        let msg: ServerMessage;
        try {
          msg = JSON.parse(event.data) as ServerMessage;
        } catch {
          return;
        }

        switch (msg.type) {
          case 'room:init':
            setPeers(msg.peers);
            setRemoteCursors({});
            onCanvasMessageRef.current(msg);
            break;
          case 'peer:joined':
            setPeers((prev) =>
              prev.some((p) => p.clientId === msg.peer.clientId)
                ? prev
                : [...prev, msg.peer],
            );
            break;
          case 'peer:left':
            setPeers((prev) => prev.filter((p) => p.clientId !== msg.clientId));
            setRemoteCursors((prev) => {
              if (!(msg.clientId in prev)) return prev;
              const next = { ...prev };
              delete next[msg.clientId];
              return next;
            });
            break;
          case 'cursor:move':
            setRemoteCursors((prev) => ({
              ...prev,
              [msg.senderId]: {
                clientId: msg.senderId,
                name: msg.name,
                color: msg.color,
                x: msg.x,
                y: msg.y,
                lastSeen: Date.now(),
              },
            }));
            break;
          case 'shape:upsert':
          case 'shape:delete':
          case 'board:clear':
            onCanvasMessageRef.current(msg);
            break;
          case 'error':
            console.warn('[ws] server error:', msg.message);
            break;
        }
      };

      ws.onclose = () => {
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        if (closedByCleanup) return;
        setConnectionStatus('disconnected');
        const delayMs = Math.min(5000, 500 * Math.pow(2, attempt));
        attempt += 1;
        reconnectTimer = window.setTimeout(connect, delayMs);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    return () => {
      closedByCleanup = true;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      const ws = wsRef.current;
      wsRef.current = null;
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        ws.close();
      }
    };
  }, [roomId, clientId, displayName, clientColor, enabled]);

  const sendMessage = useCallback((message: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(message));
    }
  }, []);

  const sendShapeUpsert = useCallback(
    (shape: SerializedFabricObject, throttle = false) => {
      if (throttle) {
        const now = performance.now();
        const last = lastShapeMoveSentAtRef.current[shape.id] ?? 0;
        if (now - last < SHAPE_MOVE_THROTTLE_MS) {
          return;
        }
        lastShapeMoveSentAtRef.current[shape.id] = now;
      }
      sendMessage({ type: 'shape:upsert', shape });
    },
    [sendMessage],
  );

  const sendShapeDelete = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      sendMessage({ type: 'shape:delete', ids });
    },
    [sendMessage],
  );

  const sendBoardClear = useCallback(() => {
    sendMessage({ type: 'board:clear' });
  }, [sendMessage]);

  const sendCursorMove = useCallback(
    (x: number, y: number) => {
      const now = performance.now();
      if (now - lastCursorSentAtRef.current < CURSOR_THROTTLE_MS) {
        return;
      }
      lastCursorSentAtRef.current = now;
      sendMessage({ type: 'cursor:move', x, y });
    },
    [sendMessage],
  );

  return {
    connectionStatus,
    peers,
    remoteCursors,
    sendShapeUpsert,
    sendShapeDelete,
    sendBoardClear,
    sendCursorMove,
  };
}
