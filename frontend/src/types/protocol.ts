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

export type GameType = 'tictactoe' | 'battleships';

export interface TicTacToeGameState {
  gameId: string;
  gameType: 'tictactoe';
  x: number;
  y: number;
  board: string[];
  turn: 'X' | 'O';
  playerX: string | null;
  playerO: string | null;
  scoreX: number;
  scoreO: number;
  roundStatus: 'playing' | 'win' | 'stalemate';
  winner: 'X' | 'O' | null;
  winLine: number[] | null;
}

export interface BattleshipsGameState {
  gameId: string;
  gameType: 'battleships';
  x: number;
  y: number;
  gridSize: number;
  fleetSizes: number[];
  phase: 'setup' | 'playing' | 'win';
  turn: 'R' | 'B';
  playerRed: string | null;
  playerBlue: string | null;
  redReady: boolean;
  blueReady: boolean;
  redShips: number[][];
  blueShips: number[][];
  redSunkShips: number[][];
  blueSunkShips: number[][];
  redSunkIndices: number[];
  blueSunkIndices: number[];
  redShots: number[];
  blueShots: number[];
  redHits: number[];
  blueHits: number[];
  scoreRed: number;
  scoreBlue: number;
  winner: 'R' | 'B' | null;
  lastShotInfo: string | null;
}

export type GameState = TicTacToeGameState | BattleshipsGameState;

export type BattleshipsActionType =
  | 'place'
  | 'remove'
  | 'randomize'
  | 'ready'
  | 'unready'
  | 'fire';

export interface BattleshipsActionPayload {
  action: BattleshipsActionType;
  shipIndex?: number;
  startCell?: number;
  orientation?: 'H' | 'V';
  cell?: number;
}

export interface WorldRectBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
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
  | { type: 'room:policy'; allowAllEraser: boolean }
  | { type: 'game:start'; gameType: GameType; x: number; y: number }
  | { type: 'game:move'; cell: number }
  | ({ type: 'game:bs_action' } & BattleshipsActionPayload)
  | { type: 'game:discard' };

export type ServerMessage =
  | {
      type: 'room:init';
      roomId: string;
      shapes: SerializedFabricObject[];
      peers: PeerInfo[];
      adminClientId?: string | null;
      allowAllEraser?: boolean;
      game?: GameState | null;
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
      type: 'game:state';
      game: GameState | null;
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
