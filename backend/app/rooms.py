from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
from typing import Any
from fastapi import WebSocket

from .game import BattleshipsState, TicTacToeState, check_winner, is_stalemate_imminent
from .models import (
    BoardClearMessage,
    CursorMoveMessage,
    GameBattleshipsActionMessage,
    GameDiscardMessage,
    GameMoveMessage,
    GameStartMessage,
    IncomingMessage,
    LaserPointMessage,
    PeerInfo,
    ReactionPopMessage,
    RoomPolicyMessage,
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
    admin_client_id: str | None = None
    allow_all_eraser: bool = False
    game: TicTacToeState | BattleshipsState | None = None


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
        if room.admin_client_id is None or room.admin_client_id not in room.clients:
            room.admin_client_id = peer.clientId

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
                "adminClientId": room.admin_client_id,
                "allowAllEraser": room.allow_all_eraser,
                "game": room.game.to_dict(peer.clientId) if room.game else None,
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
            if room.game is not None:
                game_changed = False
                if isinstance(room.game, TicTacToeState):
                    if room.game.player_x == client_id:
                        room.game.player_x = None
                        game_changed = True
                    if room.game.player_o == client_id:
                        room.game.player_o = None
                        game_changed = True
                elif isinstance(room.game, BattleshipsState):
                    game_changed = room.game.handle_disconnect(client_id)
                if game_changed:
                    await self._broadcast_game_state(room_id)
            if room.admin_client_id == client_id:
                room.admin_client_id = next(iter(room.clients.keys()), None)
                if room.admin_client_id is not None:
                    await self.broadcast(
                        room_id,
                        {
                            "type": "room:policy",
                            "adminClientId": room.admin_client_id,
                            "allowAllEraser": room.allow_all_eraser,
                        },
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
            allowed_ids: list[str] = []
            blocked_count = 0
            for shape_id in message.ids:
                existing = room.shapes.get(shape_id)
                if not room.allow_all_eraser and existing is not None:
                    owner = existing.get("ownerId")
                    if isinstance(owner, str) and owner.strip() and owner != client_id:
                        blocked_count += 1
                        continue
                room.shapes.pop(shape_id, None)
                allowed_ids.append(shape_id)

            if blocked_count > 0 and not allowed_ids:
                await session.websocket.send_json(
                    {
                        "type": "error",
                        "message": "Admin has locked erasing other users' strokes",
                    }
                )
                return

            if not allowed_ids:
                return

            await self.broadcast(
                room_id,
                {
                    "type": "shape:delete",
                    "ids": allowed_ids,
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
        elif isinstance(message, RoomPolicyMessage):
            if client_id != room.admin_client_id:
                await session.websocket.send_json(
                    {
                        "type": "error",
                        "message": "Only the room admin can lock or unlock Eraser (All)",
                    }
                )
                return
            room.allow_all_eraser = message.allowAllEraser
            await self.broadcast(
                room_id,
                {
                    "type": "room:policy",
                    "adminClientId": room.admin_client_id,
                    "allowAllEraser": room.allow_all_eraser,
                },
            )
        elif isinstance(message, GameStartMessage):
            if client_id != room.admin_client_id:
                await session.websocket.send_json(
                    {
                        "type": "error",
                        "message": "Only the room owner can start a game",
                    }
                )
                return
            if message.gameType == "battleships":
                room.game = BattleshipsState(x=message.x, y=message.y)
            else:
                room.game = TicTacToeState(x=message.x, y=message.y)
            await self._broadcast_game_state(room_id)
        elif isinstance(message, GameDiscardMessage):
            if client_id != room.admin_client_id:
                await session.websocket.send_json(
                    {
                        "type": "error",
                        "message": "Only the room owner can discard the game",
                    }
                )
                return
            room.game = None
            await self._broadcast_game_state(room_id)
        elif isinstance(message, GameMoveMessage):
            game = room.game
            if not isinstance(game, TicTacToeState) or game.round_status != "playing":
                return
            if game.board[message.cell] != "":
                return

            if game.turn == "X":
                if game.player_x is None:
                    if game.player_o == client_id:
                        return
                    game.player_x = client_id
                elif game.player_x != client_id:
                    return
                game.board[message.cell] = "X"
                next_turn = "O"
            else:
                if game.player_o is None:
                    if game.player_x == client_id:
                        return
                    game.player_o = client_id
                elif game.player_o != client_id:
                    return
                game.board[message.cell] = "O"
                next_turn = "X"

            winner, win_line = check_winner(game.board)
            if winner is not None:
                game.round_status = "win"
                game.winner = winner
                game.win_line = win_line
                if winner == "X":
                    game.score_x += 1
                else:
                    game.score_o += 1
                self._schedule_round_reset(room_id, game.game_id, game.round_gen)
            elif is_stalemate_imminent(game.board, next_turn):
                game.round_status = "stalemate"
                self._schedule_round_reset(room_id, game.game_id, game.round_gen)
            else:
                game.turn = next_turn  # type: ignore[assignment]

            await self._broadcast_game_state(room_id)
        elif isinstance(message, GameBattleshipsActionMessage):
            game = room.game
            if not isinstance(game, BattleshipsState):
                return

            changed = False
            won = False
            if message.action == "fire":
                if message.cell is not None:
                    changed, won = game.fire_shot(client_id, message.cell)
            elif game.phase == "setup":
                role = game.ensure_seat(client_id)
                if role is not None:
                    if message.action == "place":
                        if (
                            message.shipIndex is not None
                            and message.startCell is not None
                            and message.orientation is not None
                        ):
                            changed = game.place_ship(
                                role,
                                message.shipIndex,
                                message.startCell,
                                message.orientation,
                            )
                    elif message.action == "remove":
                        if message.shipIndex is not None:
                            changed = game.remove_ship(role, message.shipIndex)
                    elif message.action == "randomize":
                        changed = game.randomize_fleet(role)
                    elif message.action == "ready":
                        changed = game.lock_ready(role, True)
                    elif message.action == "unready":
                        changed = game.lock_ready(role, False)

            if not changed:
                return

            if won:
                self._schedule_round_reset(room_id, game.game_id, game.round_gen, delay=2.4)

            await self._broadcast_game_state(room_id)

    def _schedule_round_reset(
        self,
        room_id: str,
        game_id: str,
        round_gen: int,
        delay: float = 1.4,
    ) -> None:
        async def _reset_after_delay() -> None:
            await asyncio.sleep(delay)
            room = self._rooms.get(room_id)
            if room is None or room.game is None:
                return
            if room.game.game_id != game_id or room.game.round_gen != round_gen:
                return
            room.game.reset_round()
            await self._broadcast_game_state(room_id)

        asyncio.create_task(_reset_after_delay())

    async def _broadcast_game_state(self, room_id: str) -> None:
        room = self._rooms.get(room_id)
        if room is None:
            return

        stale_clients: list[str] = []
        for cid, session in list(room.clients.items()):
            payload = {
                "type": "game:state",
                "game": room.game.to_dict(cid) if room.game else None,
            }
            try:
                await session.websocket.send_json(payload)
            except Exception:
                stale_clients.append(cid)

        for cid in stale_clients:
            room.clients.pop(cid, None)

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
