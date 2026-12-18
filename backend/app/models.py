from __future__ import annotations

from typing import Annotated, Any, Literal, Union
from pydantic import BaseModel, Field, TypeAdapter, field_validator


class PeerInfo(BaseModel):
    clientId: str
    name: str
    color: str


class ShapeUpsertMessage(BaseModel):
    type: Literal["shape:upsert"]
    shape: dict[str, Any]

    @field_validator("shape")
    @classmethod
    def shape_must_have_id(cls, value: dict[str, Any]) -> dict[str, Any]:
        shape_id = value.get("id")
        if not isinstance(shape_id, str) or not shape_id.strip():
            raise ValueError("shape must include a non-empty string 'id'")
        return value


class ShapeDeleteMessage(BaseModel):
    type: Literal["shape:delete"]
    ids: list[str]


class BoardClearMessage(BaseModel):
    type: Literal["board:clear"]


class CursorMoveMessage(BaseModel):
    type: Literal["cursor:move"]
    x: float
    y: float


class LaserPointMessage(BaseModel):
    type: Literal["laser:point"]
    strokeId: str = Field(min_length=1, max_length=64)
    x: float
    y: float
    ended: bool = False


class ReactionPopMessage(BaseModel):
    type: Literal["reaction:pop"]
    emoji: str = Field(min_length=1, max_length=16)
    x: float
    y: float


class ViewportSyncMessage(BaseModel):
    type: Literal["viewport:sync"]
    zoom: float = Field(ge=0.1, le=10.0)
    panX: float
    panY: float
    mode: Literal["live", "summon"] = "live"


class RoomPolicyMessage(BaseModel):
    type: Literal["room:policy"]
    allowAllEraser: bool


IncomingMessage = Annotated[
    Union[
        ShapeUpsertMessage,
        ShapeDeleteMessage,
        BoardClearMessage,
        CursorMoveMessage,
        LaserPointMessage,
        ReactionPopMessage,
        ViewportSyncMessage,
        RoomPolicyMessage,
    ],
    Field(discriminator="type"),
]

incoming_message_adapter: TypeAdapter[IncomingMessage] = TypeAdapter(IncomingMessage)
