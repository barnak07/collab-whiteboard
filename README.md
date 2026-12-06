# Collab Whiteboard

A real-time multiplayer 2D whiteboard built with **React + TypeScript**, **Fabric.js (v6)**, and a **Python (FastAPI)** WebSocket backend.

**Live Demo:** [https://collab-whiteboard-sandy.vercel.app](https://collab-whiteboard-sandy.vercel.app)

> **Note:** The backend runs on Render's free tier and sleeps after 15 minutes of inactivity. If you are the first visitor after an idle period, wait ~30–50 seconds for the connection badge to turn green (`connected`).

---

## Features
- **Live Multiplayer Sync:** Real-time object creation, movement, scaling, rotation, text editing, deletion, and board clearing across connected peers.
- **Live Remote Cursors:** World-space cursor broadcasting projected locally through each user's pan/zoom `viewportTransform`.
- **Isolated Rooms:** Join the shared `default` room, enter a custom room ID, or click **New Room** / **Share** to generate and copy a private invite link (`?room=<id>`).
- **Drawing & Navigation Tools:** Select (`V`), Pan (`H` or hold `Space`), Freehand Pen (`P`), Rectangle (`R`), Ellipse (`O`), Line (`L`), Text (`T`), color swatches, stroke widths, mouse-wheel zoom, and `Delete`/`Backspace` removal.

---

## Architecture
- **React UI Shell (`useState` for lightweight UI only):** Renders floating toolbar, room/connection badge, name prompt modal, and remote cursor overlay.
- **Imperative Fabric.js Engine (`useRef` only):** React renders `<canvas>` once, hands it to Fabric inside `useEffect`, and calls `canvas.dispose()` on cleanup (React `<StrictMode>` safe). Fabric owns all shapes and its render loop without syncing shape arrays into React state.
- **UUID-Keyed WebSocket Protocol:** Every Fabric object carries a custom `id` serialized via `toObject(['id'])`, with an `isApplyingRemoteRef` guard to prevent echo loops.
- **FastAPI WebSocket Server:** Validates incoming JSON payloads via Pydantic v2 discriminated unions, maintains per-room shape state in memory, and broadcasts mutations to other connected peers.

---

## Project Structure
```text
whiteboard/
├── backend/
│   ├── app/
│   │   ├── main.py          # FastAPI app, /health, WS /ws/{room_id}
│   │   ├── models.py        # Pydantic v2 message schemas
│   │   └── rooms.py         # RoomManager & in-memory room state
│   ├── tests/
│   │   └── test_ws_rooms.py # FastAPI TestClient WebSocket tests
│   └── requirements.txt
└── frontend/
    ├── src/
    │   ├── components/      # Toolbar, ConnectionBadge, NamePromptModal, RemoteCursors
    │   ├── hooks/           # useFabricCanvas, useWhiteboardSocket
    │   └── types/           # TypeScript WebSocket protocol types
    └── vite.config.ts       # Local dev proxy (/ws, /health -> 127.0.0.1:8000)
```

---

## Local Development

### 1. Backend (FastAPI)
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Run backend tests:
```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest -v
```

### 2. Frontend (React + Vite)
```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` in two browser tabs to test locally.

### Production Environment Variable (Frontend)
Set `VITE_WS_URL` when deploying the frontend separately (e.g., on Vercel):
```env
VITE_WS_URL=wss://your-backend-service.onrender.com
```
