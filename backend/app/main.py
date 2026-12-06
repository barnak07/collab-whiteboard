from __future__ import annotations

import uuid
import anyio
from fastapi import FastAPI, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import ValidationError

from .models import PeerInfo, incoming_message_adapter
from .rooms import RoomManager

app = FastAPI(title="Multiplayer Whiteboard API", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

room_manager = RoomManager()


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.websocket("/ws/{room_id}")
async def whiteboard_ws(
    websocket: WebSocket,
    room_id: str,
    client_id: str | None = Query(default=None),
    name: str = Query(default="Guest"),
    color: str = Query(default="#3b82f6"),
) -> None:
    resolved_client_id = client_id or str(uuid.uuid4())
    peer = PeerInfo(
        clientId=resolved_client_id,
        name=name[:32] if name.strip() else "Guest",
        color=color,
    )
    await room_manager.connect(room_id, websocket, peer)
    try:
        while True:
            raw_data = await websocket.receive_json()
            try:
                message = incoming_message_adapter.validate_python(raw_data)
            except ValidationError as exc:
                await websocket.send_json(
                    {
                        "type": "error",
                        "message": "Invalid message payload",
                        "detail": exc.errors(),
                    }
                )
                continue
            await room_manager.handle_message(room_id, resolved_client_id, message)
    except WebSocketDisconnect:
        pass
    finally:
        with anyio.CancelScope(shield=True):
            await room_manager.disconnect(room_id, resolved_client_id)
