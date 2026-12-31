import { useEffect, useMemo, useState } from 'react';
import { RotateCw, Shuffle, Check } from 'lucide-react';
import {
  BattleshipsActionPayload,
  BattleshipsGameState,
  GameState,
  TicTacToeGameState,
  WorldRectBounds,
} from '../types/protocol';

const BOUNDARY_BUFFER = 22;

const TTT_CARD_WIDTH = 348;
const TTT_CARD_HEIGHT = 420;

const BS_CARD_WIDTH = 576;
const BS_CARD_HEIGHT = 446;

function getCardDimensions(game: GameState): { width: number; height: number } {
  if (game.gameType === 'battleships') {
    return { width: BS_CARD_WIDTH, height: BS_CARD_HEIGHT };
  }
  return { width: TTT_CARD_WIDTH, height: TTT_CARD_HEIGHT };
}

export function getGameBounds(game: GameState | null): WorldRectBounds | null {
  if (!game) return null;
  const { width, height } = getCardDimensions(game);
  const totalWidth = width + BOUNDARY_BUFFER * 2;
  const totalHeight = height + BOUNDARY_BUFFER * 2;
  return {
    left: game.x - totalWidth / 2,
    top: game.y - totalHeight / 2,
    right: game.x + totalWidth / 2,
    bottom: game.y + totalHeight / 2,
  };
}

interface GameOverlayProps {
  game: GameState | null;
  selfClientId: string;
  isPanning: boolean;
  zoom: number;
  viewportVersion: number;
  worldToScreen: (wx: number, wy: number) => { x: number; y: number };
  onCellClick: (cell: number) => void;
  onBattleshipsAction: (payload: BattleshipsActionPayload) => void;
  onWheelZoom: (clientX: number, clientY: number, deltaY: number) => void;
  onPointerMoveClient: (clientX: number, clientY: number) => void;
}

export function GameOverlay({
  game,
  selfClientId,
  isPanning,
  zoom,
  viewportVersion: _viewportVersion,
  worldToScreen,
  onCellClick,
  onBattleshipsAction,
  onWheelZoom,
  onPointerMoveClient,
}: GameOverlayProps) {
  if (!game) return null;

  const { width, height } = getCardDimensions(game);
  const totalWidth = width + BOUNDARY_BUFFER * 2;
  const totalHeight = height + BOUNDARY_BUFFER * 2;
  const topLeft = worldToScreen(
    game.x - totalWidth / 2,
    game.y - totalHeight / 2,
  );

  return (
    <div
      className="game-zone-overlay"
      style={{
        left: `${topLeft.x}px`,
        top: `${topLeft.y}px`,
        width: `${totalWidth}px`,
        height: `${totalHeight}px`,
        transform: `scale(${zoom})`,
        transformOrigin: 'top left',
        pointerEvents: isPanning ? 'none' : 'auto',
      }}
      onWheel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onWheelZoom(e.clientX, e.clientY, e.deltaY);
      }}
      onPointerMove={(e) => onPointerMoveClient(e.clientX, e.clientY)}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        className="game-boundary-buffer"
        aria-label={
          game.gameType === 'battleships'
            ? 'Battleships game area'
            : 'Tic-Tac-Toe game area'
        }
      >
        {game.gameType === 'battleships' ? (
          <BattleshipsBoard
            game={game}
            selfClientId={selfClientId}
            onAction={onBattleshipsAction}
          />
        ) : (
          <TicTacToeBoard
            game={game}
            selfClientId={selfClientId}
            onCellClick={onCellClick}
          />
        )}
      </div>
    </div>
  );
}

function TicTacToeBoard({
  game,
  selfClientId,
  onCellClick,
}: {
  game: TicTacToeGameState;
  selfClientId: string;
  onCellClick: (cell: number) => void;
}) {
  const canPlayTurn = (() => {
    if (game.roundStatus !== 'playing') return false;
    if (game.turn === 'X') {
      if (game.playerX === null) return game.playerO !== selfClientId;
      return game.playerX === selfClientId;
    }
    if (game.playerO === null) return game.playerX !== selfClientId;
    return game.playerO === selfClientId;
  })();

  const statusText = (() => {
    if (game.roundStatus === 'win') {
      return `${game.winner} Wins!`;
    }
    if (game.roundStatus === 'stalemate') {
      return 'Stalemate — resetting';
    }
    if (game.turn === 'X') {
      if (game.playerX === selfClientId) return 'Your turn (X)';
      if (game.playerX === null && game.playerO !== selfClientId) {
        return 'Tap a square to play X';
      }
      return "Waiting for X's move";
    }
    if (game.playerO === selfClientId) return 'Your turn (O)';
    if (game.playerO === null && game.playerX !== selfClientId) {
      return 'Tap a square to play O';
    }
    return 'Waiting for another player (O)';
  })();

  const winSet = new Set(game.winLine ?? []);
  const isLoser =
    game.roundStatus === 'win' &&
    ((game.winner === 'X' && game.playerO === selfClientId) ||
      (game.winner === 'O' && game.playerX === selfClientId));

  return (
    <div className={`game-card ${isLoser ? 'is-loser' : ''}`}>
      <div className="game-header">
        <span className="game-title-badge">XOX</span>
        <span
          className={`game-status-text ${
            game.roundStatus === 'win'
              ? game.winner === 'X'
                ? 'x-accent'
                : 'o-accent'
              : game.roundStatus === 'stalemate'
                ? 'stalemate-accent'
                : game.turn === 'X'
                  ? 'x-accent'
                  : 'o-accent'
          }`}
        >
          {statusText}
        </span>
      </div>

      <div className="ttt-grid" role="grid" aria-label="Tic-Tac-Toe grid">
        {game.board.map((mark, idx) => {
          const isWinningCell = winSet.has(idx);
          const clickable = canPlayTurn && mark === '';
          return (
            <button
              key={idx}
              type="button"
              className={`ttt-cell ${clickable ? 'clickable' : ''} ${
                isWinningCell ? 'winning' : ''
              } ${mark === 'X' ? 'is-x' : mark === 'O' ? 'is-o' : ''}`}
              disabled={!clickable}
              onClick={() => onCellClick(idx)}
              aria-label={`Cell ${idx + 1}${mark ? `: ${mark}` : ''}`}
            >
              {mark === 'X' && (
                <svg viewBox="0 0 48 48" className="ttt-mark ttt-x" aria-hidden="true">
                  <line x1="12" y1="12" x2="36" y2="36" />
                  <line x1="36" y1="12" x2="12" y2="36" />
                </svg>
              )}
              {mark === 'O' && (
                <svg viewBox="0 0 48 48" className="ttt-mark ttt-o" aria-hidden="true">
                  <circle cx="24" cy="24" r="13" />
                </svg>
              )}
            </button>
          );
        })}
      </div>

      <div className="ttt-scoreboard" aria-label="Tic-Tac-Toe score">
        <div className="ttt-score-pill score-x">
          <span className="ttt-score-symbol">X</span>
          <span className="ttt-score-value">{game.scoreX}</span>
        </div>
        <span className="ttt-score-sep">vs</span>
        <div className="ttt-score-pill score-o">
          <span className="ttt-score-symbol">O</span>
          <span className="ttt-score-value">{game.scoreO}</span>
        </div>
      </div>
    </div>
  );
}

function computePreviewCells(
  startCell: number,
  length: number,
  orientation: 'H' | 'V',
  gridSize: number,
): number[] | null {
  const row = Math.floor(startCell / gridSize);
  const col = startCell % gridSize;
  if (orientation === 'H') {
    if (col + length > gridSize) return null;
    return Array.from({ length }, (_, i) => row * gridSize + col + i);
  }
  if (row + length > gridSize) return null;
  return Array.from({ length }, (_, i) => (row + i) * gridSize + col);
}

function BattleshipsBoard({
  game,
  selfClientId,
  onAction,
}: {
  game: BattleshipsGameState;
  selfClientId: string;
  onAction: (payload: BattleshipsActionPayload) => void;
}) {
  const [selectedShipIdx, setSelectedShipIdx] = useState<number>(0);
  const [orientation, setOrientation] = useState<'H' | 'V'>('H');
  const [hoverCell, setHoverCell] = useState<number | null>(null);

  const myRole: 'R' | 'B' | null =
    game.playerRed === selfClientId
      ? 'R'
      : game.playerBlue === selfClientId
        ? 'B'
        : null;

  const projectedSetupRole: 'R' | 'B' | null =
    myRole ??
    (game.phase === 'setup'
      ? game.playerRed === null
        ? 'R'
        : game.playerBlue === null
          ? 'B'
          : null
      : null);

  const effectiveLeftRole: 'R' | 'B' =
    myRole ?? (game.phase === 'setup' ? projectedSetupRole ?? 'R' : 'R');

  const myShips = useMemo(() => {
    const raw =
      effectiveLeftRole === 'R' ? game.redShips : game.blueShips;
    return raw.length === game.fleetSizes.length
      ? raw
      : game.fleetSizes.map(() => [] as number[]);
  }, [effectiveLeftRole, game.redShips, game.blueShips, game.fleetSizes]);

  const myReady =
    effectiveLeftRole === 'R' ? game.redReady : game.blueReady;
  const oppReady =
    effectiveLeftRole === 'R' ? game.blueReady : game.redReady;

  const canModifySetup =
    game.phase === 'setup' &&
    (myRole !== null || projectedSetupRole !== null) &&
    !(myRole !== null && myReady);

  const allShipsPlaced = useMemo(
    () =>
      game.fleetSizes.every(
        (size, idx) => (myShips[idx]?.length ?? 0) === size,
      ),
    [game.fleetSizes, myShips],
  );

  // Advance selectedShipIdx to next unplaced ship automatically
  useEffect(() => {
    if (!canModifySetup) return;
    if ((myShips[selectedShipIdx]?.length ?? 0) === 0) return;
    const nextUnplaced = myShips.findIndex((s) => s.length === 0);
    if (nextUnplaced !== -1) {
      setSelectedShipIdx(nextUnplaced);
    }
  }, [myShips, selectedShipIdx, canModifySetup]);

  // Press R to rotate while placing ships
  useEffect(() => {
    if (!canModifySetup) return;
    const handleKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        setOrientation((o) => (o === 'H' ? 'V' : 'H'));
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [canModifySetup]);

  // Reset hover when phase changes
  useEffect(() => {
    setHoverCell(null);
  }, [game.phase, game.gameId]);

  const myShipCellToIdx = useMemo(() => {
    const map = new Map<number, number>();
    myShips.forEach((ship, idx) => {
      ship.forEach((c) => map.set(c, idx));
    });
    return map;
  }, [myShips]);

  const oppVisibleShips =
    effectiveLeftRole === 'R' ? game.blueShips : game.redShips;
  const oppShipCells = useMemo(() => {
    const set = new Set<number>();
    oppVisibleShips.forEach((ship) => ship.forEach((c) => set.add(c)));
    return set;
  }, [oppVisibleShips]);

  const mySunkCells = useMemo(() => {
    const sunk =
      effectiveLeftRole === 'R' ? game.redSunkShips : game.blueSunkShips;
    const set = new Set<number>();
    sunk.forEach((ship) => ship.forEach((c) => set.add(c)));
    return set;
  }, [effectiveLeftRole, game.redSunkShips, game.blueSunkShips]);

  const oppSunkShips =
    effectiveLeftRole === 'R' ? game.blueSunkShips : game.redSunkShips;
  const oppSunkIndices = useMemo(
    () =>
      new Set(
        effectiveLeftRole === 'R'
          ? game.blueSunkIndices
          : game.redSunkIndices,
      ),
    [effectiveLeftRole, game.blueSunkIndices, game.redSunkIndices],
  );
  const oppSunkCells = useMemo(() => {
    const set = new Set<number>();
    oppSunkShips.forEach((ship) => ship.forEach((c) => set.add(c)));
    return set;
  }, [oppSunkShips]);

  const shotsAtLeft = useMemo(
    () => new Set(effectiveLeftRole === 'R' ? game.blueShots : game.redShots),
    [effectiveLeftRole, game.blueShots, game.redShots],
  );

  const hitsAtLeft = useMemo(
    () => new Set(effectiveLeftRole === 'R' ? game.blueHits : game.redHits),
    [effectiveLeftRole, game.blueHits, game.redHits],
  );

  const shotsAtRight = useMemo(
    () => new Set(effectiveLeftRole === 'R' ? game.redShots : game.blueShots),
    [effectiveLeftRole, game.redShots, game.blueShots],
  );

  const hitsAtRight = useMemo(
    () => new Set(effectiveLeftRole === 'R' ? game.redHits : game.blueHits),
    [effectiveLeftRole, game.redHits, game.blueHits],
  );

  const previewInfo = useMemo(() => {
    if (!canModifySetup || hoverCell === null) {
      return { cells: new Set<number>(), valid: false };
    }
    const len = game.fleetSizes[selectedShipIdx] ?? 0;
    const cells = computePreviewCells(
      hoverCell,
      len,
      orientation,
      game.gridSize,
    );
    if (!cells) {
      return { cells: new Set<number>([hoverCell]), valid: false };
    }
    const occupiedByOther = cells.some((c) => {
      const owner = myShipCellToIdx.get(c);
      return owner !== undefined && owner !== selectedShipIdx;
    });
    return { cells: new Set(cells), valid: !occupiedByOther };
  }, [
    canModifySetup,
    hoverCell,
    game.fleetSizes,
    game.gridSize,
    selectedShipIdx,
    orientation,
    myShipCellToIdx,
  ]);

  const isMyTurnToFire =
    game.phase === 'playing' && myRole !== null && game.turn === myRole;

  const statusText = (() => {
    if (game.phase === 'win') {
      return game.winner === 'R' ? 'Red Sunk Enemy Fleet!' : 'Blue Sunk Enemy Fleet!';
    }
    if (game.phase === 'playing') {
      if (isMyTurnToFire) {
        if (!game.lastShotInfo) return 'Your turn — fire on Target';
        const isStreak =
          game.lastShotInfo.includes('hit') ||
          game.lastShotInfo.includes('sunk');
        return isStreak
          ? `${game.lastShotInfo} Fire again`
          : `Your turn — ${game.lastShotInfo}`;
      }
      if (myRole !== null) {
        return game.lastShotInfo
          ? `Opponent turn — ${game.lastShotInfo}`
          : "Waiting for opponent's shot";
      }
      return game.turn === 'R' ? "Red's turn" : "Blue's turn";
    }
    if (myRole === null && projectedSetupRole === null) {
      return 'Match full — spectating setup';
    }
    if (myRole !== null && myReady) {
      return oppReady ? 'Starting battle...' : 'Locked in — waiting for opponent';
    }
    if (oppReady) {
      return 'Opponent ready! Place fleet & lock in';
    }
    return 'Place your 4 ships (R to rotate)';
  })();

  const statusAccentClass =
    game.phase === 'win'
      ? game.winner === 'R'
        ? 'x-accent'
        : 'o-accent'
      : game.phase === 'playing'
        ? game.turn === 'R'
          ? 'x-accent'
          : 'o-accent'
        : myRole === 'B' || projectedSetupRole === 'B'
          ? 'o-accent'
          : 'x-accent';

  const leftTitle =
    myRole !== null
      ? `Your Fleet (${myRole === 'R' ? 'Red' : 'Blue'})`
      : game.phase === 'setup' && projectedSetupRole
        ? `Your Fleet (${projectedSetupRole === 'R' ? 'Red' : 'Blue'})`
        : 'Red Fleet';

  const rightTitle =
    myRole !== null
      ? `Target (${myRole === 'R' ? 'Blue' : 'Red'})`
      : game.phase === 'setup' && projectedSetupRole
        ? `Opponent (${projectedSetupRole === 'R' ? 'Blue' : 'Red'})`
        : 'Blue Fleet';

  const totalCells = game.gridSize * game.gridSize;
  const fleetTintClass = effectiveLeftRole === 'R' ? 'team-red' : 'team-blue';
  const oppTintClass = effectiveLeftRole === 'R' ? 'team-blue' : 'team-red';

  const handleLeftCellClick = (cell: number) => {
    if (!canModifySetup) return;
    const existingShipIdx = myShipCellToIdx.get(cell);
    if (existingShipIdx !== undefined) {
      setSelectedShipIdx(existingShipIdx);
      onAction({ action: 'remove', shipIndex: existingShipIdx });
      return;
    }
    onAction({
      action: 'place',
      shipIndex: selectedShipIdx,
      startCell: cell,
      orientation,
    });
  };

  const isLoser =
    game.phase === 'win' &&
    ((game.winner === 'R' && game.playerBlue === selfClientId) ||
      (game.winner === 'B' && game.playerRed === selfClientId));

  return (
    <div className={`game-card bs-card ${isLoser ? 'is-loser' : ''}`}>
      <div className="game-header">
        <span className="game-title-badge">BATTLESHIPS</span>
        <span className={`game-status-text ${statusAccentClass}`}>
          {statusText}
        </span>
      </div>

      <div className="bs-grids-row">
        <div className="bs-grid-col">
          <div className="bs-grid-label">
            <span>{leftTitle}</span>
            {game.phase === 'setup' && myReady && (
              <span className="bs-ready-pill">Ready</span>
            )}
          </div>
          <div
            className="bs-grid"
            role="grid"
            aria-label={leftTitle}
            onMouseLeave={() => setHoverCell(null)}
          >
            {Array.from({ length: totalCells }, (_, idx) => {
              const hasShip = myShipCellToIdx.has(idx);
              const shotHere = shotsAtLeft.has(idx);
              const isHit = hitsAtLeft.has(idx);
              const isSunk = mySunkCells.has(idx);
              const isPreview = previewInfo.cells.has(idx);
              return (
                <button
                  key={idx}
                  type="button"
                  className={[
                    'bs-cell',
                    hasShip ? `has-ship ${fleetTintClass}` : '',
                    isHit ? 'hit' : shotHere ? 'miss' : '',
                    isSunk ? 'sunk' : '',
                    isPreview
                      ? previewInfo.valid
                        ? 'preview-valid'
                        : 'preview-invalid'
                      : '',
                    canModifySetup ? 'editable' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  disabled={!canModifySetup}
                  onMouseEnter={() => {
                    if (canModifySetup) setHoverCell(idx);
                  }}
                  onClick={() => handleLeftCellClick(idx)}
                  aria-label={`Fleet cell ${idx + 1}`}
                >
                  {isHit && <span className="bs-hit-mark" />}
                  {shotHere && !isHit && <span className="bs-miss-dot" />}
                </button>
              );
            })}
          </div>
        </div>

        <div className="bs-grid-col">
          <div className="bs-grid-label">
            <span>{rightTitle}</span>
            {game.phase === 'setup' && oppReady && (
              <span className="bs-ready-pill">Ready</span>
            )}
          </div>
          <div className="bs-grid" role="grid" aria-label={rightTitle}>
            {Array.from({ length: totalCells }, (_, idx) => {
              const shotHere = shotsAtRight.has(idx);
              const isSunk = oppSunkCells.has(idx);
              const revealedShip =
                game.phase === 'win' && oppShipCells.has(idx);
              const isHit = hitsAtRight.has(idx);
              const canFire = isMyTurnToFire && !shotHere;
              return (
                <button
                  key={idx}
                  type="button"
                  className={[
                    'bs-cell',
                    revealedShip ? `has-ship ${oppTintClass}` : '',
                    isSunk ? `has-ship ${oppTintClass} sunk` : '',
                    isHit ? 'hit' : shotHere ? 'miss' : '',
                    canFire ? 'targetable' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  disabled={!canFire}
                  onClick={() => onAction({ action: 'fire', cell: idx })}
                  aria-label={`Target cell ${idx + 1}`}
                >
                  {isHit && <span className="bs-hit-mark" />}
                  {shotHere && !isHit && <span className="bs-miss-dot" />}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {game.phase === 'setup' ? (
        <div className="bs-controls-bar">
          <div className="bs-ship-chips" aria-label="Ships to place">
            {game.fleetSizes.map((size, idx) => {
              const placed = (myShips[idx]?.length ?? 0) === size;
              return (
                <button
                  key={idx}
                  type="button"
                  className={`bs-ship-chip ${
                    selectedShipIdx === idx && !placed ? 'selected' : ''
                  } ${placed ? 'placed' : ''}`}
                  disabled={!canModifySetup}
                  onClick={() => {
                    if (placed) {
                      onAction({ action: 'remove', shipIndex: idx });
                    }
                    setSelectedShipIdx(idx);
                  }}
                  title={
                    placed
                      ? `Size ${size} placed (click to remove)`
                      : `Select size ${size} ship`
                  }
                >
                  {size}
                </button>
              );
            })}
          </div>

          <div className="bs-action-btns">
            <button
              type="button"
              className="bs-ctrl-btn"
              disabled={!canModifySetup}
              onClick={() => setOrientation((o) => (o === 'H' ? 'V' : 'H'))}
              title="Rotate ship (R)"
            >
              <RotateCw size={12} />
              <span>{orientation}</span>
            </button>
            <button
              type="button"
              className="bs-ctrl-btn"
              disabled={!canModifySetup}
              onClick={() => onAction({ action: 'randomize' })}
              title="Randomize fleet"
            >
              <Shuffle size={12} />
              <span>Random</span>
            </button>
            <button
              type="button"
              className={`bs-ctrl-btn primary ${myReady ? 'locked' : ''}`}
              disabled={
                myRole === null
                  ? !projectedSetupRole || !allShipsPlaced
                  : !allShipsPlaced
              }
              onClick={() =>
                onAction({ action: myReady ? 'unready' : 'ready' })
              }
            >
              <Check size={12} />
              <span>{myReady ? 'Locked' : 'Ready'}</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="bs-controls-bar bs-fleet-tracker">
          <span className="bs-tracker-label">Target Fleet:</span>
          <div className="bs-ship-chips">
            {game.fleetSizes.map((size, idx) => {
              const isShipSunk = oppSunkIndices.has(idx);
              return (
                <span
                  key={idx}
                  className={`bs-ship-badge ${isShipSunk ? 'sunk' : ''}`}
                >
                  {size}
                </span>
              );
            })}
          </div>
        </div>
      )}

      <div className="ttt-scoreboard" aria-label="Battleships score">
        <div className="ttt-score-pill score-x">
          <span className="ttt-score-symbol">Red</span>
          <span className="ttt-score-value">{game.scoreRed}</span>
        </div>
        <span className="ttt-score-sep">vs</span>
        <div className="ttt-score-pill score-o">
          <span className="ttt-score-symbol">Blue</span>
          <span className="ttt-score-value">{game.scoreBlue}</span>
        </div>
      </div>
    </div>
  );
}
