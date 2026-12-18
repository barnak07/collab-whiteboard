import {
  Ellipse,
  FabricObject,
  Line,
  Path,
  Point,
  Polygon,
  Rect,
  util,
} from 'fabric';

interface XY {
  x: number;
  y: number;
}

export type MagicSnapResult =
  | { kind: 'raw'; label: string }
  | {
      kind: 'line' | 'rect' | 'circle' | 'ellipse' | 'triangle';
      label: string;
      shape: FabricObject;
    };

function dist(a: XY, b: XY): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function pointToSegDist(p: XY, a: XY, b: XY): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return dist(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function polygonArea(pts: XY[]): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

function resample(pts: XY[], n: number): XY[] {
  if (pts.length < 2) return pts.slice();
  const cum = [0];
  for (let i = 1; i < pts.length; i += 1) {
    cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
  }
  const total = cum[cum.length - 1];
  if (total === 0) return pts.slice();
  const out: XY[] = [];
  let seg = 0;
  for (let k = 0; k < n; k += 1) {
    const target = (k / (n - 1)) * total;
    while (seg < cum.length - 2 && cum[seg + 1] < target) seg += 1;
    const span = cum[seg + 1] - cum[seg] || 1;
    const t = (target - cum[seg]) / span;
    out.push({
      x: pts[seg].x + t * (pts[seg + 1].x - pts[seg].x),
      y: pts[seg].y + t * (pts[seg + 1].y - pts[seg].y),
    });
  }
  return out;
}

function rdp(pts: XY[], eps: number): XY[] {
  if (pts.length < 3) return pts;
  let maxD = 0;
  let idx = 0;
  const end = pts.length - 1;
  for (let i = 1; i < end; i += 1) {
    const d = pointToSegDist(pts[i], pts[0], pts[end]);
    if (d > maxD) {
      maxD = d;
      idx = i;
    }
  }
  if (maxD > eps) {
    const left = rdp(pts.slice(0, idx + 1), eps);
    const right = rdp(pts.slice(idx), eps);
    return left.slice(0, -1).concat(right);
  }
  return [pts[0], pts[end]];
}

export function extractScenePointsFromPath(pathObj: Path): XY[] {
  const matrix = pathObj.calcTransformMatrix();
  const ox = -(pathObj.pathOffset?.x ?? 0);
  const oy = -(pathObj.pathOffset?.y ?? 0);
  const toScene = (x: number, y: number): XY => {
    const pt = util.transformPoint(new Point(x + ox, y + oy), matrix);
    return { x: pt.x, y: pt.y };
  };

  const pts: XY[] = [];
  let start: XY | null = null;
  let curr: XY | null = null;

  for (const cmd of pathObj.path) {
    const op = cmd[0];
    if (op === 'M') {
      const pt = toScene(cmd[1] as number, cmd[2] as number);
      start = pt;
      curr = pt;
      pts.push(pt);
    } else if (op === 'L' && curr) {
      const next = toScene(cmd[1] as number, cmd[2] as number);
      pts.push(next);
      curr = next;
    } else if (op === 'Q' && curr) {
      const ctrl = toScene(cmd[1] as number, cmd[2] as number);
      const end = toScene(cmd[3] as number, cmd[4] as number);
      for (let i = 1; i <= 4; i += 1) {
        const t = i / 4;
        const mt = 1 - t;
        pts.push({
          x: mt * mt * curr.x + 2 * mt * t * ctrl.x + t * t * end.x,
          y: mt * mt * curr.y + 2 * mt * t * ctrl.y + t * t * end.y,
        });
      }
      curr = end;
    } else if (op === 'C' && curr) {
      const c1 = toScene(cmd[1] as number, cmd[2] as number);
      const c2 = toScene(cmd[3] as number, cmd[4] as number);
      const end = toScene(cmd[5] as number, cmd[6] as number);
      for (let i = 1; i <= 6; i += 1) {
        const t = i / 6;
        const mt = 1 - t;
        pts.push({
          x:
            mt * mt * mt * curr.x +
            3 * mt * mt * t * c1.x +
            3 * mt * t * t * c2.x +
            t * t * t * end.x,
          y:
            mt * mt * mt * curr.y +
            3 * mt * mt * t * c1.y +
            3 * mt * t * t * c2.y +
            t * t * t * end.y,
        });
      }
      curr = end;
    } else if (op === 'Z' && start) {
      pts.push(start);
      curr = start;
    }
  }
  return pts;
}

export function beautifyMagicPath(
  pathObj: Path,
  strokeColor: string,
  strokeWidth: number,
  selectable: boolean,
): MagicSnapResult {
  const pts = extractScenePointsFromPath(pathObj);
  if (pts.length < 3) return { kind: 'raw', label: 'Freehand' };

  let totalLen = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pts.length; i += 1) {
    const p = pts[i];
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
    if (i > 0) totalLen += dist(pts[i - 1], p);
  }

  const w = maxX - minX;
  const h = maxY - minY;
  const diag = Math.hypot(w, h);
  if (totalLen < 20) return { kind: 'raw', label: 'Freehand' };

  const p0 = pts[0];
  const pLast = pts[pts.length - 1];
  const endDist = dist(p0, pLast);

  const commonProps = {
    fill: 'transparent',
    stroke: strokeColor,
    strokeWidth,
    strokeUniform: true,
    selectable,
    evented: selectable,
  };

  // 1. Line check
  if (endDist > 22 && endDist / totalLen > 0.89) {
    let maxPerp = 0;
    for (const p of pts) {
      maxPerp = Math.max(maxPerp, pointToSegDist(p, p0, pLast));
    }
    if (maxPerp / endDist < 0.12) {
      return {
        kind: 'line',
        label: 'Snapped: Line',
        shape: new Line([p0.x, p0.y, pLast.x, pLast.y], commonProps),
      };
    }
  }

  // Closed shape check
  const isClosed = endDist < Math.max(38, diag * 0.40) && totalLen > 48;
  if (!isClosed || w < 14 || h < 14) {
    return { kind: 'raw', label: 'Freehand' };
  }

  const sampled = resample(pts, 72);
  const boxArea = w * h;
  const area = polygonArea(sampled);
  const areaRatio = area / boxArea;

  // 2. Evaluate Ellipse / Circle candidate
  const boxCx = (minX + maxX) / 2;
  const boxCy = (minY + maxY) / 2;
  const meanCx = sampled.reduce((s, p) => s + p.x, 0) / sampled.length;
  const meanCy = sampled.reduce((s, p) => s + p.y, 0) / sampled.length;
  const rx = w / 2;
  const ry = h / 2;

  const evalEllipse = (cx: number, cy: number) => {
    const rNorms = sampled.map((p) =>
      Math.hypot((p.x - cx) / rx, (p.y - cy) / ry),
    );
    const meanR = rNorms.reduce((a, b) => a + b, 0) / rNorms.length;
    const variance =
      rNorms.reduce((a, b) => a + (b - meanR) ** 2, 0) / rNorms.length;
    const stdR = Math.sqrt(variance);
    const maxDev = Math.max(...rNorms.map((r) => Math.abs(r - 1)));
    const score = stdR + Math.abs(meanR - 1) + Math.abs(areaRatio - Math.PI / 4) * 0.6;
    return { cx, cy, meanR, stdR, maxDev, score };
  };

  const ellBox = evalEllipse(boxCx, boxCy);
  const ellMean = evalEllipse(meanCx, meanCy);
  const ellBest = ellBox.stdR <= ellMean.stdR ? ellBox : ellMean;
  const ellipseValid =
    Math.abs(ellBest.meanR - 1) < 0.17 &&
    ellBest.stdR < 0.16 &&
    ellBest.maxDev < 0.42 &&
    areaRatio > 0.58 &&
    areaRatio < 0.90;

  // 3. Evaluate Rectangle candidate (requires corner visits + high area ratio)
  let edgeErrSum = 0;
  let edgeErrMax = 0;
  let nearLeft = 0;
  let nearRight = 0;
  let nearTop = 0;
  let nearBottom = 0;
  const corners: XY[] = [
    { x: minX, y: minY },
    { x: maxX, y: minY },
    { x: maxX, y: maxY },
    { x: minX, y: maxY },
  ];
  const cornerMinDist = [Infinity, Infinity, Infinity, Infinity];

  for (const p of sampled) {
    const dl = Math.abs(p.x - minX) / w;
    const dr = Math.abs(p.x - maxX) / w;
    const dt = Math.abs(p.y - minY) / h;
    const db = Math.abs(p.y - maxY) / h;
    const m = Math.min(dl, dr, dt, db);
    edgeErrSum += m;
    edgeErrMax = Math.max(edgeErrMax, m);
    if (dl < 0.14) nearLeft += 1;
    if (dr < 0.14) nearRight += 1;
    if (dt < 0.14) nearTop += 1;
    if (db < 0.14) nearBottom += 1;

    for (let c = 0; c < 4; c += 1) {
      cornerMinDist[c] = Math.min(cornerMinDist[c], dist(p, corners[c]) / diag);
    }
  }

  const cornersVisited = cornerMinDist.filter((d) => d < 0.115).length;
  const meanEdgeErr = edgeErrSum / sampled.length;
  const rectScore = meanEdgeErr * 2.2 + Math.abs(areaRatio - 1.0) * 0.7;
  const rectValid =
    meanEdgeErr < 0.08 &&
    edgeErrMax < 0.22 &&
    nearLeft > 4 &&
    nearRight > 4 &&
    nearTop > 4 &&
    nearBottom > 4 &&
    cornersVisited >= 3 &&
    areaRatio >= 0.78;

  // Pick best match when Ellipse and Rectangle compete
  if (ellipseValid && (!rectValid || ellBest.score <= rectScore)) {
    const aspectDiff = Math.abs(rx - ry) / Math.max(rx, ry);
    if (aspectDiff < 0.18) {
      const r = (rx + ry) / 2;
      return {
        kind: 'circle',
        label: 'Snapped: Circle',
        shape: new Ellipse({
          left: boxCx - r,
          top: boxCy - r,
          rx: r,
          ry: r,
          ...commonProps,
        }),
      };
    }
    return {
      kind: 'ellipse',
      label: 'Snapped: Ellipse',
      shape: new Ellipse({
        left: minX,
        top: minY,
        rx,
        ry,
        ...commonProps,
      }),
    };
  }

  if (rectValid) {
    return {
      kind: 'rect',
      label: 'Snapped: Rectangle',
      shape: new Rect({
        left: minX,
        top: minY,
        width: w,
        height: h,
        rx: 4,
        ry: 4,
        ...commonProps,
      }),
    };
  }

  // 4. Triangle check (rotate loop to start at point farthest from centroid so mid-edge starts work)
  let farIdx = 0;
  let farDist = -1;
  for (let i = 0; i < sampled.length; i += 1) {
    const d = dist(sampled[i], { x: meanCx, y: meanCy });
    if (d > farDist) {
      farDist = d;
      farIdx = i;
    }
  }
  const rotated = sampled.slice(farIdx).concat(sampled.slice(0, farIdx));
  const closedRotated = rotated.concat([rotated[0]]);

  for (const epsFactor of [0.085, 0.105, 0.07]) {
    const simplified = rdp(closedRotated, diag * epsFactor);
    const verts = simplified.slice(0, -1);
    if (verts.length === 3) {
      const triArea = polygonArea(verts);
      const triAreaRatio = triArea / boxArea;
      let maxTriErr = 0;
      for (const p of sampled) {
        const d0 = pointToSegDist(p, verts[0], verts[1]);
        const d1 = pointToSegDist(p, verts[1], verts[2]);
        const d2 = pointToSegDist(p, verts[2], verts[0]);
        maxTriErr = Math.max(maxTriErr, Math.min(d0, d1, d2));
      }
      if (triAreaRatio > 0.25 && triAreaRatio < 0.72 && maxTriErr < diag * 0.11) {
        return {
          kind: 'triangle',
          label: 'Snapped: Triangle',
          shape: new Polygon(verts, commonProps),
        };
      }
    }
  }

  return { kind: 'raw', label: 'Freehand' };
}
