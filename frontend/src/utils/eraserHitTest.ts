import {
  Ellipse,
  FabricObject,
  IText,
  Line,
  Path,
  Point,
  Polygon,
  Rect,
  TMat2D,
  util,
} from 'fabric';
import { EraserScope } from '../types/protocol';

function pointToSegmentDistSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    return (px - ax) * (px - ax) + (py - ay) * (py - ay);
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return (px - cx) * (px - cx) + (py - cy) * (py - cy);
}

function toScene(x: number, y: number, matrix: TMat2D): { x: number; y: number } {
  const pt = util.transformPoint(new Point(x, y), matrix);
  return { x: pt.x, y: pt.y };
}

function hasOpaqueFill(obj: FabricObject): boolean {
  return (
    typeof obj.fill === 'string' &&
    obj.fill.trim() !== '' &&
    obj.fill !== 'transparent'
  );
}

function isPointNearPolyline(
  scenePt: Point,
  pts: { x: number; y: number }[],
  closed: boolean,
  thresholdSq: number,
): boolean {
  if (pts.length === 0) return false;
  if (pts.length === 1) {
    const dx = scenePt.x - pts[0].x;
    const dy = scenePt.y - pts[0].y;
    return dx * dx + dy * dy <= thresholdSq;
  }
  for (let i = 1; i < pts.length; i += 1) {
    if (
      pointToSegmentDistSq(
        scenePt.x,
        scenePt.y,
        pts[i - 1].x,
        pts[i - 1].y,
        pts[i].x,
        pts[i].y,
      ) <= thresholdSq
    ) {
      return true;
    }
  }
  if (closed && pts.length > 2) {
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (
      pointToSegmentDistSq(
        scenePt.x,
        scenePt.y,
        last.x,
        last.y,
        first.x,
        first.y,
      ) <= thresholdSq
    ) {
      return true;
    }
  }
  return false;
}

function isPointHittingPath(
  pathObj: Path,
  scenePt: Point,
  matrix: TMat2D,
  thresholdSq: number,
): boolean {
  const ox = -(pathObj.pathOffset?.x ?? 0);
  const oy = -(pathObj.pathOffset?.y ?? 0);
  let start: { x: number; y: number } | null = null;
  let curr: { x: number; y: number } | null = null;

  for (const cmd of pathObj.path) {
    const op = cmd[0];
    if (op === 'M') {
      const pt = toScene((cmd[1] as number) + ox, (cmd[2] as number) + oy, matrix);
      start = pt;
      curr = pt;
    } else if (op === 'L' && curr) {
      const next = toScene((cmd[1] as number) + ox, (cmd[2] as number) + oy, matrix);
      if (
        pointToSegmentDistSq(scenePt.x, scenePt.y, curr.x, curr.y, next.x, next.y) <=
        thresholdSq
      ) {
        return true;
      }
      curr = next;
    } else if (op === 'Q' && curr) {
      const ctrl = toScene((cmd[1] as number) + ox, (cmd[2] as number) + oy, matrix);
      const end = toScene((cmd[3] as number) + ox, (cmd[4] as number) + oy, matrix);
      const steps = 6;
      let prev = curr;
      for (let i = 1; i <= steps; i += 1) {
        const t = i / steps;
        const mt = 1 - t;
        const sx = mt * mt * curr.x + 2 * mt * t * ctrl.x + t * t * end.x;
        const sy = mt * mt * curr.y + 2 * mt * t * ctrl.y + t * t * end.y;
        if (
          pointToSegmentDistSq(scenePt.x, scenePt.y, prev.x, prev.y, sx, sy) <=
          thresholdSq
        ) {
          return true;
        }
        prev = { x: sx, y: sy };
      }
      curr = end;
    } else if (op === 'C' && curr) {
      const c1 = toScene((cmd[1] as number) + ox, (cmd[2] as number) + oy, matrix);
      const c2 = toScene((cmd[3] as number) + ox, (cmd[4] as number) + oy, matrix);
      const end = toScene((cmd[5] as number) + ox, (cmd[6] as number) + oy, matrix);
      const steps = 8;
      let prev = curr;
      for (let i = 1; i <= steps; i += 1) {
        const t = i / steps;
        const mt = 1 - t;
        const sx =
          mt * mt * mt * curr.x +
          3 * mt * mt * t * c1.x +
          3 * mt * t * t * c2.x +
          t * t * t * end.x;
        const sy =
          mt * mt * mt * curr.y +
          3 * mt * mt * t * c1.y +
          3 * mt * t * t * c2.y +
          t * t * t * end.y;
        if (
          pointToSegmentDistSq(scenePt.x, scenePt.y, prev.x, prev.y, sx, sy) <=
          thresholdSq
        ) {
          return true;
        }
        prev = { x: sx, y: sy };
      }
      curr = end;
    } else if (op === 'Z' && curr && start) {
      if (
        pointToSegmentDistSq(
          scenePt.x,
          scenePt.y,
          curr.x,
          curr.y,
          start.x,
          start.y,
        ) <= thresholdSq
      ) {
        return true;
      }
      curr = start;
    }
  }

  return curr
    ? (scenePt.x - curr.x) ** 2 + (scenePt.y - curr.y) ** 2 <= thresholdSq
    : false;
}

export function isPointHittingObject(
  obj: FabricObject,
  scenePt: Point,
  radiusScene: number,
): boolean {
  const strokeHalf =
    ((obj.strokeWidth ?? 0) * Math.max(obj.scaleX ?? 1, obj.scaleY ?? 1)) / 2;
  const threshold = radiusScene + strokeHalf;
  const bbox = obj.getBoundingRect();

  if (
    scenePt.x < bbox.left - threshold ||
    scenePt.x > bbox.left + bbox.width + threshold ||
    scenePt.y < bbox.top - threshold ||
    scenePt.y > bbox.top + bbox.height + threshold
  ) {
    return false;
  }

  const thresholdSq = threshold * threshold;
  const matrix = obj.calcTransformMatrix();

  if (obj instanceof Path) {
    if (hasOpaqueFill(obj) && obj.containsPoint(scenePt)) {
      return true;
    }
    return isPointHittingPath(obj, scenePt, matrix, thresholdSq);
  }

  if (obj instanceof Line) {
    const { x1, y1, x2, y2 } = obj.calcLinePoints();
    const p1 = toScene(x1, y1, matrix);
    const p2 = toScene(x2, y2, matrix);
    return (
      pointToSegmentDistSq(scenePt.x, scenePt.y, p1.x, p1.y, p2.x, p2.y) <=
      thresholdSq
    );
  }

  if (obj instanceof Rect) {
    if (hasOpaqueFill(obj) && obj.containsPoint(scenePt)) {
      return true;
    }
    const hw = (obj.width ?? 0) / 2;
    const hh = (obj.height ?? 0) / 2;
    const corners = [
      toScene(-hw, -hh, matrix),
      toScene(hw, -hh, matrix),
      toScene(hw, hh, matrix),
      toScene(-hw, hh, matrix),
    ];
    return isPointNearPolyline(scenePt, corners, true, thresholdSq);
  }

  if (obj instanceof Ellipse) {
    if (hasOpaqueFill(obj) && obj.containsPoint(scenePt)) {
      return true;
    }
    const rx = obj.rx ?? (obj.width ?? 0) / 2;
    const ry = obj.ry ?? (obj.height ?? 0) / 2;
    const segments = 24;
    const pts: { x: number; y: number }[] = [];
    for (let i = 0; i < segments; i += 1) {
      const theta = (i / segments) * Math.PI * 2;
      pts.push(toScene(rx * Math.cos(theta), ry * Math.sin(theta), matrix));
    }
    return isPointNearPolyline(scenePt, pts, true, thresholdSq);
  }

  if (obj instanceof Polygon) {
    if (hasOpaqueFill(obj) && obj.containsPoint(scenePt)) {
      return true;
    }
    const ox = -(obj.pathOffset?.x ?? 0);
    const oy = -(obj.pathOffset?.y ?? 0);
    const pts = obj.points.map((pt) => toScene(pt.x + ox, pt.y + oy, matrix));
    return isPointNearPolyline(scenePt, pts, true, thresholdSq);
  }

  if (obj instanceof IText) {
    return true;
  }

  return obj.containsPoint(scenePt);
}

export function findObjectsHitByEraserSegment(
  objects: FabricObject[],
  fromPt: Point,
  toPt: Point,
  radiusScene: number,
  scope: EraserScope,
  clientId: string,
): FabricObject[] {
  const dist = Math.hypot(toPt.x - fromPt.x, toPt.y - fromPt.y);
  const stepSize = Math.max(4, radiusScene * 0.6);
  const steps = Math.max(1, Math.ceil(dist / stepSize));

  const hitSet = new Set<FabricObject>();
  for (let i = objects.length - 1; i >= 0; i -= 1) {
    const obj = objects[i];
    if (scope === 'own' && obj.get('ownerId') !== clientId) {
      continue;
    }
    for (let s = 0; s <= steps; s += 1) {
      const t = s / steps;
      const sample = new Point(
        fromPt.x + (toPt.x - fromPt.x) * t,
        fromPt.y + (toPt.y - fromPt.y) * t,
      );
      if (isPointHittingObject(obj, sample, radiusScene)) {
        hitSet.add(obj);
        break;
      }
    }
  }

  return Array.from(hitSet);
}
