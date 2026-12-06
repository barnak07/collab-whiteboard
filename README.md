# Collab Whiteboard

A real-time multiplayer 2D whiteboard built with **React + TypeScript**, **Fabric.js (v6)**, and a **Python (FastAPI)** WebSocket backend.

**Live Demo:** [https://collab-whiteboard-barnak.vercel.app](https://collab-whiteboard-barnak.vercel.app)

> **Note:** The backend runs on Render's free tier and sleeps after 15 minutes of inactivity. If you are the first visitor after an idle period, wait ~30–50 seconds for the connection badge to turn green (`connected`).

---

## Features
- **Live Multiplayer Sync:** Real-time object creation, movement, scaling, rotation, text editing, deletion, and board clearing across connected peers.
- **Live Remote Cursors:** World-space cursor broadcasting projected locally through each user's pan/zoom viewport.
- **Isolated Rooms:** Join `default`, enter a custom room ID, or click **New Room** / **Share** to generate and copy a private invite link (`?room=<id>`).
- **Drawing & Navigation Tools:** Select (`V`), Pan (`H` or hold `Space`), Freehand Pen (`P`), Rectangle (`R`), Ellipse (`O`), Line (`L`), Text (`T`), color swatches, stroke widths, mouse-wheel zoom, and `Delete`/`Backspace` removal.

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
