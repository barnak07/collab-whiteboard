import { useState } from 'react';
import { Check, Copy, Plus, Users } from 'lucide-react';
import { ConnectionStatus, PeerInfo } from '../types/protocol';

interface ConnectionBadgeProps {
  roomId: string;
  displayName: string;
  clientColor: string;
  status: ConnectionStatus;
  peers: PeerInfo[];
  onCreateNewRoom: () => void;
}

export function ConnectionBadge({
  roomId,
  displayName,
  clientColor,
  status,
  peers,
  onCreateNewRoom,
}: ConnectionBadgeProps) {
  const [copied, setCopied] = useState(false);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard API may be unavailable in non-HTTPS contexts
    }
  };

  return (
    <div className="connection-badge">
      <div className="status-pill">
        <span className={`status-dot ${status}`} />
        <span className="status-text">{status}</span>
      </div>

      <span className="badge-sep" />

      <div className="room-label" title={`Room: ${roomId}`}>
        Room: <strong>{roomId}</strong>
      </div>

      <span className="badge-sep" />

      <div className="peers-count" title="Connected users in room">
        <Users size={15} />
        <span>{peers.length + 1}</span>
      </div>

      <div className="peer-avatars">
        <span
          className="peer-dot self"
          style={{ backgroundColor: clientColor }}
          title={`${displayName} (You)`}
        >
          {displayName.slice(0, 1).toUpperCase()}
        </span>
        {peers.slice(0, 4).map((peer) => (
          <span
            key={peer.clientId}
            className="peer-dot"
            style={{ backgroundColor: peer.color }}
            title={peer.name}
          >
            {peer.name.slice(0, 1).toUpperCase()}
          </span>
        ))}
      </div>

      <button
        type="button"
        className="copy-link-btn"
        onClick={onCreateNewRoom}
        title="Start a fresh private room"
      >
        <Plus size={14} />
        <span>New Room</span>
      </button>

      <button
        type="button"
        className="copy-link-btn"
        onClick={handleCopyLink}
        title="Copy invite URL"
      >
        {copied ? <Check size={14} /> : <Copy size={14} />}
        <span>{copied ? 'Copied' : 'Share'}</span>
      </button>
    </div>
  );
}
