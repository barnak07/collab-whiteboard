import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  Eye,
  Lock,
  Navigation,
  Plus,
  Sparkles,
  Unlock,
  Users,
} from 'lucide-react';
import { ConnectionStatus, PeerInfo } from '../types/protocol';

interface ConnectionBadgeProps {
  roomId: string;
  selfClientId: string;
  adminClientId: string | null;
  allowAllEraser: boolean;
  displayName: string;
  clientColor: string;
  status: ConnectionStatus;
  peers: PeerInfo[];
  spotlightClientId: string | null;
  followingClientId: string | null;
  onToggleAllowAllEraser: () => void;
  onToggleSpotlight: (clientId: string) => void;
  onToggleFollow: (clientId: string) => void;
  onSummonPeers: () => void;
  onCreateNewRoom: () => void;
}

export function ConnectionBadge({
  roomId,
  selfClientId,
  adminClientId,
  allowAllEraser,
  displayName,
  clientColor,
  status,
  peers,
  spotlightClientId,
  followingClientId,
  onToggleAllowAllEraser,
  onToggleSpotlight,
  onToggleFollow,
  onSummonPeers,
  onCreateNewRoom,
}: ConnectionBadgeProps) {
  const isAdmin = adminClientId === selfClientId;
  const [copied, setCopied] = useState(false);
  const [summoned, setSummoned] = useState(false);
  const [openPeerMenuId, setOpenPeerMenuId] = useState<string | null>(null);
  const avatarsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openPeerMenuId) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (avatarsRef.current && !avatarsRef.current.contains(e.target as Node)) {
        setOpenPeerMenuId(null);
      }
    };
    window.addEventListener('pointerdown', handlePointerDown);
    return () => window.removeEventListener('pointerdown', handlePointerDown);
  }, [openPeerMenuId]);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard API may be unavailable in non-HTTPS contexts
    }
  };

  const handleSummon = () => {
    onSummonPeers();
    setSummoned(true);
    window.setTimeout(() => setSummoned(false), 1400);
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

      <div className="peer-avatars" ref={avatarsRef}>
        <div className="peer-avatar-wrap self-wrap">
          <button
            type="button"
            className={`peer-dot self peer-dot-btn ${
              spotlightClientId === selfClientId ? 'spotlighted' : ''
            }`}
            style={{ backgroundColor: clientColor }}
            onClick={() => {
              setOpenPeerMenuId(null);
              onToggleSpotlight(selfClientId);
            }}
            title={`${displayName} (You${isAdmin ? ' · Room Admin' : ''}) — Click to spotlight your strokes`}
            aria-pressed={spotlightClientId === selfClientId}
          >
            {displayName.slice(0, 1).toUpperCase()}
          </button>
          {isAdmin && (
            <span className="admin-crown-badge" title="Room Admin">
              <Crown size={9} />
            </span>
          )}
        </div>

        {peers.slice(0, 5).map((peer) => {
          const isSpotlight = spotlightClientId === peer.clientId;
          const isFollowing = followingClientId === peer.clientId;
          const isPeerAdmin = adminClientId === peer.clientId;
          const isOpen = openPeerMenuId === peer.clientId;

          return (
            <div key={peer.clientId} className="peer-avatar-wrap">
              <button
                type="button"
                className={`peer-dot peer-dot-btn ${
                  isSpotlight ? 'spotlighted' : ''
                } ${isFollowing ? 'following' : ''}`}
                style={{ backgroundColor: peer.color }}
                onClick={() =>
                  setOpenPeerMenuId((prev) =>
                    prev === peer.clientId ? null : peer.clientId,
                  )
                }
                title={`${peer.name}${isPeerAdmin ? ' (Room Admin)' : ''} — Click for Spotlight & Follow`}
                aria-expanded={isOpen}
              >
                {peer.name.slice(0, 1).toUpperCase()}
              </button>
              {isPeerAdmin && (
                <span className="admin-crown-badge" title="Room Admin">
                  <Crown size={9} />
                </span>
              )}

              {isOpen && (
                <div className="peer-action-menu" role="menu">
                  <div className="peer-action-header">{peer.name}</div>
                  <button
                    type="button"
                    className={`peer-action-item ${isSpotlight ? 'active' : ''}`}
                    onClick={() => {
                      onToggleSpotlight(peer.clientId);
                      setOpenPeerMenuId(null);
                    }}
                  >
                    <Sparkles size={13} />
                    <span>{isSpotlight ? 'Clear Spotlight' : 'Spotlight Strokes'}</span>
                  </button>
                  <button
                    type="button"
                    className={`peer-action-item ${isFollowing ? 'active' : ''}`}
                    onClick={() => {
                      onToggleFollow(peer.clientId);
                      setOpenPeerMenuId(null);
                    }}
                  >
                    <Eye size={13} />
                    <span>{isFollowing ? 'Stop Following' : 'Follow View'}</span>
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {isAdmin ? (
        <button
          type="button"
          className={`admin-policy-btn ${allowAllEraser ? 'unlocked' : 'locked'}`}
          onClick={onToggleAllowAllEraser}
          title={
            allowAllEraser
              ? 'Admin: Eraser (All) is UNLOCKED for members. Click to lock to Own only.'
              : 'Admin: Eraser (All) is LOCKED. Click to unlock Own/All choice for members.'
          }
          aria-pressed={allowAllEraser}
        >
          {allowAllEraser ? <Unlock size={13} /> : <Lock size={13} />}
          <span>{allowAllEraser ? 'All Eraser: On' : 'All Eraser: Locked'}</span>
        </button>
      ) : (
        <span
          className={`admin-policy-status ${allowAllEraser ? 'unlocked' : 'locked'}`}
          title={
            allowAllEraser
              ? 'Room Admin has unlocked Eraser (All)'
              : 'Room Admin has locked erasing others’ strokes (Own only)'
          }
        >
          {allowAllEraser ? <Unlock size={12} /> : <Lock size={12} />}
          <span>{allowAllEraser ? 'All: On' : 'All: Locked'}</span>
        </span>
      )}

      {peers.length > 0 && (
        <button
          type="button"
          className="copy-link-btn"
          onClick={handleSummon}
          title="Bring everyone to your current pan & zoom view"
        >
          <Navigation size={13} />
          <span>{summoned ? 'Brought!' : 'Bring All'}</span>
        </button>
      )}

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
