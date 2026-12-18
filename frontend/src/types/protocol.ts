export type ToolType =
  | 'select'
  | 'pen'
  | 'magic-pen'
  | 'eraser'
  | 'laser'
  | 'emoji'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'text'
  | 'pan';

export type EraserScope = 'own' | 'all';

export type ViewportSyncMode = 'live' | 'summon';

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected';

export interface PeerInfo {
  clientId: string;
  name: string;
  color: string;
}

export interface RemoteCursor {
  clientId: string;
  name: string;
  color: string;
  x: number;
  y: number;
  lastSeen: number;
}

export interface SerializedFabricObject {
  id: string;
  ownerId?: string;
  isScratchpad?: boolean;
  type: string;
  [key: string]: unknown;
}

export interface LaserSample {
  x: number;
  y: number;
  createdAt: number;
}

export interface LaserTrail {
  strokeId: string;
  color: string;
  points: LaserSample[];
}

export interface FloatingReaction {
  id: string;
  emoji: string;
  x: number;
  y: number;
  senderId: string;
  name: string;
  color: string;
  createdAt: number;
}

export type ClientMessage =
  | { type: 'shape:upsert'; shape: SerializedFabricObject }
  | { type: 'shape:delete'; ids: string[] }
  | { type: 'board:clear' }
  | { type: 'cursor:move'; x: number; y: number }
  | { type: 'laser:point'; strokeId: string; x: number; y: number; ended: boolean }
  | { type: 'reaction:pop'; emoji: string; x: number; y: number }
  | {
      type: 'viewport:sync';
      zoom: number;
      panX: number;
      panY: number;
      mode: ViewportSyncMode;
    }
  | { type: 'room:policy'; allowAllEraser: boolean };

export type ServerMessage =
  | {
      type: 'room:init';
      roomId: string;
      shapes: SerializedFabricObject[];
      peers: PeerInfo[];
      adminClientId?: string | null;
      allowAllEraser?: boolean;
    }
  | {
      type: 'shape:upsert';
      shape: SerializedFabricObject;
      senderId: string;
    }
  | {
      type: 'shape:delete';
      ids: string[];
      senderId: string;
    }
  | {
      type: 'board:clear';
      senderId: string;
    }
  | {
      type: 'cursor:move';
      x: number;
      y: number;
      senderId: string;
      name: string;
      color: string;
    }
  | {
      type: 'laser:point';
      strokeId: string;
      x: number;
      y: number;
      ended: boolean;
      senderId: string;
      color: string;
    }
  | {
      type: 'reaction:pop';
      emoji: string;
      x: number;
      y: number;
      senderId: string;
      name: string;
      color: string;
    }
  | {
      type: 'viewport:sync';
      zoom: number;
      panX: number;
      panY: number;
      mode: ViewportSyncMode;
      senderId: string;
      name: string;
    }
  | {
      type: 'room:policy';
      adminClientId: string | null;
      allowAllEraser: boolean;
    }
  | {
      type: 'peer:joined';
      peer: PeerInfo;
    }
  | {
      type: 'peer:left';
      clientId: string;
    }
  | {
      type: 'error';
      message: string;
    };
