import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { GameState } from '../types/protocol';

interface GameOutcomeOverlayProps {
  game: GameState | null;
  selfClientId: string;
}

interface ConfettiPiece {
  leftPct: number;
  driftPx: number;
  rotateDeg: number;
  durationMs: number;
  delayMs: number;
  widthPx: number;
  heightPx: number;
  color: string;
  isRound: boolean;
}

const CONFETTI_COLORS = [
  '#ef4444',
  '#3b82f6',
  '#f59e0b',
  '#10b981',
  '#a855f7',
  '#ec4899',
  '#06b6d4',
];

const CONFETTI_COUNT = 52;

function buildConfettiPieces(): ConfettiPiece[] {
  return Array.from({ length: CONFETTI_COUNT }, (_, idx) => {
    const spread = ((idx * 37 + 13) % 100);
    const driftSign = idx % 2 === 0 ? 1 : -1;
    const driftMag = 24 + ((idx * 29) % 72);
    const isSquare = idx % 3 === 0;
    return {
      leftPct: 2 + spread * 0.96,
      driftPx: driftSign * driftMag,
      rotateDeg: driftSign * (360 + ((idx * 83) % 420)),
      durationMs: 1750 + ((idx * 173) % 950),
      delayMs: (idx % 12) * 55,
      widthPx: isSquare ? 8 : 7,
      heightPx: isSquare ? 8 : 14,
      color: CONFETTI_COLORS[idx % CONFETTI_COLORS.length],
      isRound: idx % 7 === 0,
    };
  });
}

function resolveGameOutcome(
  game: GameState | null,
  selfClientId: string,
): { outcomeKey: string; result: 'win' | 'lose' } | null {
  if (!game) return null;

  let winnerId: string | null = null;
  let loserId: string | null = null;
  let outcomeKey: string | null = null;

  if (game.gameType === 'tictactoe') {
    if (game.roundStatus !== 'win' || !game.winner) return null;
    winnerId = game.winner === 'X' ? game.playerX : game.playerO;
    loserId = game.winner === 'X' ? game.playerO : game.playerX;
    outcomeKey = `${game.gameId}:ttt:${game.scoreX + game.scoreO}`;
  } else {
    if (game.phase !== 'win' || !game.winner) return null;
    winnerId = game.winner === 'R' ? game.playerRed : game.playerBlue;
    loserId = game.winner === 'R' ? game.playerBlue : game.playerRed;
    outcomeKey = `${game.gameId}:bs:${game.scoreRed + game.scoreBlue}`;
  }

  if (winnerId && selfClientId === winnerId) {
    return { outcomeKey, result: 'win' };
  }
  if (loserId && selfClientId === loserId) {
    return { outcomeKey, result: 'lose' };
  }
  return null;
}

export function GameOutcomeOverlay({
  game,
  selfClientId,
}: GameOutcomeOverlayProps) {
  const [activeBurst, setActiveBurst] = useState<{
    id: string;
    result: 'win' | 'lose';
  } | null>(null);
  const lastOutcomeKeyRef = useRef<string | null>(null);
  const clearTimerRef = useRef<number | null>(null);

  const pieces = useMemo(() => buildConfettiPieces(), []);
  const resolved = resolveGameOutcome(game, selfClientId);

  useEffect(() => {
    if (!resolved) return;
    if (lastOutcomeKeyRef.current === resolved.outcomeKey) return;

    lastOutcomeKeyRef.current = resolved.outcomeKey;
    setActiveBurst({ id: resolved.outcomeKey, result: resolved.result });

    if (clearTimerRef.current !== null) {
      window.clearTimeout(clearTimerRef.current);
    }
    const lifetimeMs = resolved.result === 'win' ? 3000 : 2000;
    clearTimerRef.current = window.setTimeout(() => {
      setActiveBurst((curr) =>
        curr?.id === resolved.outcomeKey ? null : curr,
      );
      clearTimerRef.current = null;
    }, lifetimeMs);
  }, [resolved]);

  useEffect(() => {
    return () => {
      if (clearTimerRef.current !== null) {
        window.clearTimeout(clearTimerRef.current);
      }
    };
  }, []);

  if (!activeBurst) return null;

  if (activeBurst.result === 'lose') {
    return (
      <div
        key={activeBurst.id}
        className="game-loser-glow-overlay"
        aria-hidden="true"
      />
    );
  }

  return (
    <div
      key={activeBurst.id}
      className="game-confetti-layer"
      aria-hidden="true"
    >
      {pieces.map((p, idx) => (
        <span
          key={idx}
          className="game-confetti-piece"
          style={
            {
              left: `${p.leftPct}%`,
              width: `${p.widthPx}px`,
              height: `${p.heightPx}px`,
              backgroundColor: p.color,
              borderRadius: p.isRound ? '999px' : '2px',
              animationDuration: `${p.durationMs}ms`,
              animationDelay: `${p.delayMs}ms`,
              '--confetti-drift': `${p.driftPx}px`,
              '--confetti-spin': `${p.rotateDeg}deg`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}
