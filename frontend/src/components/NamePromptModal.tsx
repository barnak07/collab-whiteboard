import { FormEvent, useState } from 'react';

interface NamePromptModalProps {
  roomId: string;
  accentColor: string;
  onJoin: (name: string) => void;
}

export function NamePromptModal({
  roomId,
  accentColor,
  onJoin,
}: NamePromptModalProps) {
  const [value, setValue] = useState('');
  const trimmed = value.trim();

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!trimmed) return;
    onJoin(trimmed);
  };

  return (
    <div className="name-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="join-title">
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
              Room: <strong>{roomId}</strong>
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
          value={value}
          onChange={(e) => setValue(e.target.value)}
          autoFocus
        />

        <button
          type="submit"
          className="name-modal-submit"
          disabled={!trimmed}
        >
          Continue to Board
        </button>
      </form>
    </div>
  );
}
