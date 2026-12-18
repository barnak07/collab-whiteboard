from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any
from fastapi import WebSocket

from .models import (
    BoardClearMessage,
    CursorMoveMessage,
    IncomingMessage,
    LaserPointMessage,
    PeerInfo,
    ReactionPopMessage,
    ShapeDeleteMessage,
    ShapeUpsertMessage,
    ViewportSyncMessage,
)


@dataclass
class ClientSession:
    websocket: WebSocket
    peer: PeerInfo


@dataclass
class RoomState:
    clients: dict[str, ClientSession] = field(default_factory=dict)
    shapes: dict[str, dict[str, Any]] = field(default_factory=dict)


class RoomManager:
    """In-memory room manager tracking active WebSocket peers and serialized Fabric shapes."""

    def __init__(self) -> None:
        self._rooms: dict[str, RoomState] = {}

    def _get_or_create_room(self, room_id: str) -> RoomState:
        room = self._rooms.get(room_id)
        if room is None:
            room = RoomState()
            self._rooms[room_id] = room
        return room

    async def connect(self, room_id: str, websocket: WebSocket, peer: PeerInfo) -> None:
        await websocket.accept()
        room = self._get_or_create_room(room_id)
        room.clients[peer.clientId] = ClientSession(websocket=websocket, peer=peer)

        other_peers = [
            session.peer.model_dump()
            for cid, session in room.clients.items()
            if cid != peer.clientId
        ]
        await websocket.send_json(
            {
                "type": "room:init",
                "roomId": room_id,
                "shapes": list(room.shapes.values()),
                "peers": other_peers,
            }
        )

        await self.broadcast(
            room_id,
            {"type": "peer:joined", "peer": peer.model_dump()},
            exclude_client_id=peer.clientId,
        )

    async def disconnect(self, room_id: str, client_id: str) -> None:
        room = self._rooms.get(room_id)
        if room is None:
            return
        removed = room.clients.pop(client_id, None)
        if removed is not None:
            await self.broadcast(
                room_id,
                {"type": "peer:left", "clientId": client_id},
                exclude_client_id=client_id,
            )

    async def handle_message(self, room_id: str, client_id: str, message: IncomingMessage) -> None:
        room = self._rooms.get(room_id)
        if room is None:
            return
        session = room.clients.get(client_id)
        if session is None:
            return

        if isinstance(message, ShapeUpsertMessage):
            shape_id = str(message.shape["id"])
            shape_data = dict(message.shape)
            existing = room.shapes.get(shape_id)
            raw_owner = shape_data.get("ownerId")
            if not isinstance(raw_owner, str) or not raw_owner.strip():
                existing_owner = existing.get("ownerId") if existing else None
                shape_data["ownerId"] = (
                    existing_owner
                    if isinstance(existing_owner, str) and existing_owner.strip()
                    else client_id
                )
            room.shapes[shape_id] = shape_data
            await self.broadcast(
                room_id,
                {
                    "type": "shape:upsert",
                    "shape": shape_data,
                    "senderId": client_id,
                },
                exclude_client_id=client_id,
            )
        elif isinstance(message, ShapeDeleteMessage):
            if not message.ids:
                return
            for shape_id in message.ids:
                room.shapes.pop(shape_id, None)
            await self.broadcast(
                room_id,
                {
                    "type": "shape:delete",
                    "ids": message.ids,
                    "senderId": client_id,
                },
                exclude_client_id=client_id,
            )
        elif isinstance(message, BoardClearMessage):
            room.shapes.clear()
            await self.broadcast(
                room_id,
                {
                    "type": "board:clear",
                    "senderId": client_id,
                },
                exclude_client_id=client_id,
            )
        elif isinstance(message, CursorMoveMessage):
            await self.broadcast(
                room_id,
                {
                    "type": "cursor:move",
                    "x": message.x,
                    "y": message.y,
                    "senderId": client_id,
                    "name": session.peer.name,
                    "color": session.peer.color,
                },
                exclude_client_id=client_id,
            )
        elif isinstance(message, LaserPointMessage):
            await self.broadcast(
                room_id,
                {
                    "type": "laser:point",
                    "strokeId": message.strokeId,
                    "x": message.x,
                    "y": message.y,
                    "ended": message.ended,
                    "senderId": client_id,
                    "color": session.peer.color,
                },
                exclude_client_id=client_id,
            )
        elif isinstance(message, ReactionPopMessage):
            await self.broadcast(
                room_id,
                {
                    "type": "reaction:pop",
                    "emoji": message.emoji,
                    "x": message.x,
                    "y": message.y,
                    "senderId": client_id,
                    "name": session.peer.name,
                    "color": session.peer.color,
                },
                exclude_client_id=client_id,
            )
        elif isinstance(message, ViewportSyncMessage):
            await self.broadcast(
                room_id,
                {
                    "type": "viewport:sync",
                    "zoom": message.zoom,
                    "panX": message.panX,
                    "panY": message.panY,
                    "mode": message.mode,
                    "senderId": client_id,
                    "name": session.peer.name,
                },
                exclude_client_id=client_id,
            )

    async def broadcast(
        self,
        room_id: str,
        payload: dict[str, Any],
        *,
        exclude_client_id: str | None = None,
    ) -> None:
        room = self._rooms.get(room_id)
        if room is None:
            return

        stale_clients: list[str] = []
        for cid, session in list(room.clients.items()):
            if cid == exclude_client_id:
                continue
            try:
                await session.websocket.send_json(payload)
            except Exception:
                stale_clients.append(cid)

        for cid in stale_clients:
            room.clients.pop(cid, None)
