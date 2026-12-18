import { FloatingReaction } from '../types/protocol';

interface ReactionOverlayProps {
  reactions: FloatingReaction[];
  worldToScreen: (wx: number, wy: number) => { x: number; y: number };
  viewportVersion: number;
}

export function ReactionOverlay({
  reactions,
  worldToScreen,
  viewportVersion: _viewportVersion,
}: ReactionOverlayProps) {
  if (reactions.length === 0) return null;

  return (
    <div className="reactions-layer" aria-hidden="true">
      {reactions.map((reaction) => {
        const pos = worldToScreen(reaction.x, reaction.y);
        return (
          <div
            key={reaction.id}
            className="floating-reaction"
            style={{
              left: `${pos.x}px`,
              top: `${pos.y}px`,
            }}
          >
            <span
              className="reaction-ripple"
              style={{ borderColor: reaction.color }}
            />
            <span className="reaction-emoji">{reaction.emoji}</span>
            <span
              className="reaction-author"
              style={{ backgroundColor: reaction.color }}
            >
              {reaction.name}
            </span>
          </div>
        );
      })}
    </div>
  );
}
