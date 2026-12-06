import { RemoteCursor } from '../types/protocol';

interface RemoteCursorsProps {
  cursors: Record<string, RemoteCursor>;
  worldToScreen: (x: number, y: number) => { x: number; y: number };
  viewportVersion: number;
}

export function RemoteCursors({
  cursors,
  worldToScreen,
  viewportVersion: _viewportVersion,
}: RemoteCursorsProps) {
  const entries = Object.values(cursors);
  if (entries.length === 0) return null;

  return (
    <div className="cursors-layer" aria-hidden="true">
      {entries.map((cursor) => {
        const pos = worldToScreen(cursor.x, cursor.y);
        return (
          <div
            key={cursor.clientId}
            className="remote-cursor"
            style={{
              transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
            }}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill={cursor.color}
              stroke="#ffffff"
              strokeWidth="1.5"
              className="remote-cursor-arrow"
            >
              <path d="M4 3l7.5 17 2.8-6.2L20.5 11z" />
            </svg>
            <span
              className="remote-cursor-label"
              style={{ backgroundColor: cursor.color }}
            >
              {cursor.name}
            </span>
          </div>
        );
      })}
    </div>
  );
}
