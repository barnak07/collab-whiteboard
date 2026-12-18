import { useEffect, useRef } from 'react';
import { LaserTrail } from '../types/protocol';

interface LaserOverlayProps {
  trailsRef: React.MutableRefObject<Record<string, LaserTrail>>;
  activeSignal: number;
  worldToScreen: (wx: number, wy: number) => { x: number; y: number };
}

const LASER_TTL_MS = 1500;
const NEON_RED = '#ff1744';
const NEON_RED_CORE = '#fff1f2';

export function LaserOverlay({
  trailsRef,
  activeSignal,
  worldToScreen,
}: LaserOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const worldToScreenRef = useRef(worldToScreen);
  worldToScreenRef.current = worldToScreen;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const syncSize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, rect.width || window.innerWidth);
      const h = Math.max(1, rect.height || window.innerHeight);
      const targetW = Math.round(w * dpr);
      const targetH = Math.round(h * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return { w, h };
    };
    syncSize();

    let rafId = 0;
    const render = () => {
      const { w, h } = syncSize();
      const now = performance.now();
      ctx.clearRect(0, 0, w, h);

      const trails = trailsRef.current;
      let hasActive = false;

      for (const strokeId of Object.keys(trails)) {
        const trail = trails[strokeId];
        trail.points = trail.points.filter(
          (pt) => now - pt.createdAt < LASER_TTL_MS,
        );
        if (trail.points.length === 0) {
          delete trails[strokeId];
          continue;
        }
        hasActive = true;

        const pts = trail.points;
        if (pts.length === 1) {
          const alpha = Math.max(0, 1 - (now - pts[0].createdAt) / LASER_TTL_MS);
          const screen = worldToScreenRef.current(pts[0].x, pts[0].y);
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.fillStyle = NEON_RED;
          ctx.shadowColor = NEON_RED;
          ctx.shadowBlur = 18;
          ctx.beginPath();
          ctx.arc(screen.x, screen.y, 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          continue;
        }

        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (let i = 1; i < pts.length; i += 1) {
          const prev = pts[i - 1];
          const curr = pts[i];
          const age = now - curr.createdAt;
          const alpha = Math.max(0, 1 - age / LASER_TTL_MS);
          if (alpha <= 0) continue;

          const p0 = worldToScreenRef.current(prev.x, prev.y);
          const p1 = worldToScreenRef.current(curr.x, curr.y);

          ctx.globalAlpha = alpha * 0.9;
          ctx.strokeStyle = NEON_RED;
          ctx.shadowColor = NEON_RED;
          ctx.shadowBlur = 18;
          ctx.lineWidth = 4.5 + alpha * 3;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();

          ctx.globalAlpha = alpha;
          ctx.shadowBlur = 0;
          ctx.strokeStyle = NEON_RED_CORE;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.stroke();
        }
        ctx.restore();
      }

      if (hasActive) {
        rafId = window.requestAnimationFrame(render);
      }
    };

    if (Object.keys(trailsRef.current).length > 0) {
      rafId = window.requestAnimationFrame(render);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [trailsRef, activeSignal]);

  return <canvas ref={canvasRef} className="laser-layer" aria-hidden="true" />;
}
