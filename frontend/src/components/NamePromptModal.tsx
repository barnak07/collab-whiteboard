import { FormEvent, useState } from 'react';
import { Shuffle } from 'lucide-react';

interface NamePromptModalProps {
  initialRoomId: string;
  accentColor: string;
  onGenerateRoomId: () => string;
  onJoin: (name: string, roomId: string) => void;
}

export function NamePromptModal({
  initialRoomId,
  accentColor,
  onGenerateRoomId,
  onJoin,
}: NamePromptModalProps) {
  const [name, setName] = useState('');
  const [roomInput, setRoomInput] = useState(initialRoomId);
  const trimmedName = name.trim();

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!trimmedName) return;
    onJoin(trimmedName, roomInput);
  };

  return (
    <div
      className="name-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="join-title"
    >
      <form className="name-modal-card" onSubmit={handleSubmit}>
        <div className="name-modal-header">
          <span
            className="name-modal-badge"
            style={{ backgroundColor: accentColor }}
          />
          <div>
            <h2 id="join-title" className="name-modal-title">
              Join Whiteboard
            </h2>
            <p className="name-modal-subtitle">
              Collaborate live in real time
            </p>
          </div>
        </div>

        <label className="name-modal-label" htmlFor="display-name-input">
          Your name
        </label>
        <input
          id="display-name-input"
          className="name-modal-input"
          type="text"
          maxLength={32}
          placeholder="Enter your name..."
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoFocus
        />

        <label className="name-modal-label" htmlFor="room-id-input">
          Room
        </label>
        <div className="name-modal-room-row">
          <input
            id="room-id-input"
            className="name-modal-input"
            type="text"
            maxLength={40}
            placeholder="default"
            value={roomInput}
            onChange={(e) => setRoomInput(e.target.value)}
          />
          <button
            type="button"
            className="room-shuffle-btn"
            onClick={() => setRoomInput(onGenerateRoomId())}
            title="Generate a private room ID"
            aria-label="Generate a private room ID"
          >
            <Shuffle size={15} />
          </button>
        </div>

        <button
          type="submit"
          className="name-modal-submit"
          disabled={!trimmedName}
        >
          Continue to Board
        </button>
      </form>
    </div>
  );
}
