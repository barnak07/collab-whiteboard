export type ToolType =
  | 'select'
  | 'pen'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'text'
  | 'pan';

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
  type: string;
  [key: string]: unknown;
}

export type ClientMessage =
  | { type: 'shape:upsert'; shape: SerializedFabricObject }
  | { type: 'shape:delete'; ids: string[] }
  | { type: 'board:clear' }
  | { type: 'cursor:move'; x: number; y: number };

export type ServerMessage =
  | {
      type: 'room:init';
      roomId: string;
      shapes: SerializedFabricObject[];
      peers: PeerInfo[];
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
