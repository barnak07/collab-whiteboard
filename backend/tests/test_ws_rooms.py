from __future__ import annotations

from fastapi.testclient import TestClient

from app.main import app


def test_health_endpoint() -> None:
    with TestClient(app) as client:
        resp = client.get("/health")
        assert resp.status_code == 200
        assert resp.json() == {"status": "ok"}


def test_room_sync_upsert_delete_clear_and_cursors() -> None:
    room_id = "test-room-sync"

    with TestClient(app) as client:
        with (
            client.websocket_connect(f"/ws/{room_id}?client_id=u1&name=Alice&color=%23ef4444") as ws1,
            client.websocket_connect(f"/ws/{room_id}?client_id=u2&name=Bob&color=%233b82f6") as ws2,
        ):
            init1 = ws1.receive_json()
            assert init1["type"] == "room:init"
            assert init1["roomId"] == room_id
            assert init1["shapes"] == []
            assert init1["peers"] == []

            init2 = ws2.receive_json()
            assert init2["type"] == "room:init"
            assert len(init2["peers"]) == 1
            assert init2["peers"][0]["clientId"] == "u1"

            joined_notice = ws1.receive_json()
            assert joined_notice == {
                "type": "peer:joined",
                "peer": {"clientId": "u2", "name": "Bob", "color": "#3b82f6"},
            }

            shape_payload = {
                "id": "shape-uuid-1",
                "ownerId": "u1",
                "type": "Rect",
                "left": 100,
                "top": 120,
                "width": 80,
                "height": 60,
                "stroke": "#ef4444",
            }
            ws1.send_json({"type": "shape:upsert", "shape": shape_payload})
            relayed = ws2.receive_json()
            assert relayed == {
                "type": "shape:upsert",
                "shape": shape_payload,
                "senderId": "u1",
            }

            # Cursor move is ephemeral and includes sender metadata
            ws1.send_json({"type": "cursor:move", "x": 250.5, "y": 310.25})
            cursor_msg = ws2.receive_json()
            assert cursor_msg == {
                "type": "cursor:move",
                "x": 250.5,
                "y": 310.25,
                "senderId": "u1",
                "name": "Alice",
                "color": "#ef4444",
            }

            # New joiner receives persisted shape in room:init, not cursor events
            with client.websocket_connect(f"/ws/{room_id}?client_id=u3&name=Cara&color=%2310b981") as ws3:
                init3 = ws3.receive_json()
                assert init3["type"] == "room:init"
                assert init3["shapes"] == [shape_payload]
                assert {p["clientId"] for p in init3["peers"]} == {"u1", "u2"}

                assert ws1.receive_json()["type"] == "peer:joined"
                assert ws2.receive_json()["type"] == "peer:joined"

            assert ws1.receive_json() == {"type": "peer:left", "clientId": "u3"}
            assert ws2.receive_json() == {"type": "peer:left", "clientId": "u3"}

            # Delete shape (u1 unlocks All eraser first so u2 can delete u1's shape)
            ws1.send_json({"type": "room:policy", "allowAllEraser": True})
            assert ws1.receive_json() == {
                "type": "room:policy",
                "adminClientId": "u1",
                "allowAllEraser": True,
            }
            assert ws2.receive_json() == {
                "type": "room:policy",
                "adminClientId": "u1",
                "allowAllEraser": True,
            }

            ws2.send_json({"type": "shape:delete", "ids": ["shape-uuid-1"]})
            assert ws1.receive_json() == {
                "type": "shape:delete",
                "ids": ["shape-uuid-1"],
                "senderId": "u2",
            }

            # Upsert another shape then clear board
            ws1.send_json({"type": "shape:upsert", "shape": {"id": "shape-uuid-2", "type": "Ellipse"}})
            assert ws2.receive_json()["type"] == "shape:upsert"

            ws1.send_json({"type": "board:clear"})
            assert ws2.receive_json() == {"type": "board:clear", "senderId": "u1"}

        # Reconnecting after board:clear sees empty shapes
        with client.websocket_connect(f"/ws/{room_id}?client_id=u4&name=Dan&color=%238b5cf6") as ws4:
            init4 = ws4.receive_json()
            assert init4["shapes"] == []


def test_room_isolation() -> None:
    with TestClient(app) as client:
        with (
            client.websocket_connect("/ws/room-alpha?client_id=a1") as ws_a,
            client.websocket_connect("/ws/room-beta?client_id=b1") as ws_b,
        ):
            assert ws_a.receive_json()["type"] == "room:init"
            assert ws_b.receive_json()["type"] == "room:init"

            ws_a.send_json({"type": "shape:upsert", "shape": {"id": "alpha-1", "type": "Rect"}})
            ws_b.send_json({"type": "shape:upsert", "shape": {"id": "beta-1", "type": "Line"}})

        with client.websocket_connect("/ws/room-beta?client_id=b2") as ws_b2:
            init_b2 = ws_b2.receive_json()
            assert [s["id"] for s in init_b2["shapes"]] == ["beta-1"]


def test_shape_owner_id_defaulted_and_preserved() -> None:
    room_id = "test-room-owner"
    with TestClient(app) as client:
        with (
            client.websocket_connect(f"/ws/{room_id}?client_id=owner-a") as ws_a,
            client.websocket_connect(f"/ws/{room_id}?client_id=peer-b") as ws_b,
        ):
            assert ws_a.receive_json()["type"] == "room:init"
            assert ws_b.receive_json()["type"] == "room:init"
            assert ws_a.receive_json()["type"] == "peer:joined"

            # Missing ownerId defaults to sender client_id
            ws_a.send_json({"type": "shape:upsert", "shape": {"id": "s1", "type": "Path"}})
            relayed = ws_b.receive_json()
            assert relayed["shape"]["ownerId"] == "owner-a"

            # Peer modifying the shape without ownerId preserves original ownerId
            ws_b.send_json({"type": "shape:upsert", "shape": {"id": "s1", "type": "Path", "left": 50}})
            relayed_back = ws_a.receive_json()
            assert relayed_back["shape"]["ownerId"] == "owner-a"

        with client.websocket_connect(f"/ws/{room_id}?client_id=late-c") as ws_c:
            init_c = ws_c.receive_json()
            assert init_c["shapes"] == [{"id": "s1", "type": "Path", "left": 50, "ownerId": "owner-a"}]


def test_ephemeral_laser_reaction_and_viewport_sync() -> None:
    room_id = "test-room-ephemeral"
    with TestClient(app) as client:
        with (
            client.websocket_connect(f"/ws/{room_id}?client_id=u1&name=Alice&color=%23ef4444") as ws1,
            client.websocket_connect(f"/ws/{room_id}?client_id=u2&name=Bob&color=%233b82f6") as ws2,
        ):
            assert ws1.receive_json()["type"] == "room:init"
            assert ws2.receive_json()["type"] == "room:init"
            assert ws1.receive_json()["type"] == "peer:joined"

            ws1.send_json({"type": "laser:point", "strokeId": "l1", "x": 10.5, "y": 20.5, "ended": False})
            assert ws2.receive_json() == {
                "type": "laser:point",
                "strokeId": "l1",
                "x": 10.5,
                "y": 20.5,
                "ended": False,
                "senderId": "u1",
                "color": "#ef4444",
            }

            ws1.send_json({"type": "reaction:pop", "emoji": "🔥", "x": 150, "y": 220})
            assert ws2.receive_json() == {
                "type": "reaction:pop",
                "emoji": "🔥",
                "x": 150.0,
                "y": 220.0,
                "senderId": "u1",
                "name": "Alice",
                "color": "#ef4444",
            }

            ws1.send_json({"type": "viewport:sync", "zoom": 1.5, "panX": -120, "panY": 40, "mode": "summon"})
            assert ws2.receive_json() == {
                "type": "viewport:sync",
                "zoom": 1.5,
                "panX": -120.0,
                "panY": 40.0,
                "mode": "summon",
                "senderId": "u1",
                "name": "Alice",
            }

        with client.websocket_connect(f"/ws/{room_id}?client_id=u3") as ws3:
            init3 = ws3.receive_json()
            assert init3["shapes"] == []


def test_admin_eraser_policy_and_succession() -> None:
    room_id = "test-room-admin-policy"
    with TestClient(app) as client:
        with client.websocket_connect(f"/ws/{room_id}?client_id=admin-1&name=Admin") as ws_admin:
            init_admin = ws_admin.receive_json()
            assert init_admin["adminClientId"] == "admin-1"
            assert init_admin["allowAllEraser"] is False

            with client.websocket_connect(f"/ws/{room_id}?client_id=member-2&name=Member") as ws_member:
                init_member = ws_member.receive_json()
                assert init_member["adminClientId"] == "admin-1"
                assert init_member["allowAllEraser"] is False
                assert ws_admin.receive_json()["type"] == "peer:joined"

                # Admin creates a shape
                ws_admin.send_json({"type": "shape:upsert", "shape": {"id": "a1", "type": "Rect"}})
                assert ws_member.receive_json()["shape"]["ownerId"] == "admin-1"

                # Member cannot delete admin's shape while locked
                ws_member.send_json({"type": "shape:delete", "ids": ["a1"]})
                err = ws_member.receive_json()
                assert err["type"] == "error"

                # Member cannot unlock room policy
                ws_member.send_json({"type": "room:policy", "allowAllEraser": True})
                assert ws_member.receive_json()["type"] == "error"

                # Admin unlocks Eraser (All)
                ws_admin.send_json({"type": "room:policy", "allowAllEraser": True})
                assert ws_admin.receive_json()["allowAllEraser"] is True
                assert ws_member.receive_json()["allowAllEraser"] is True

                # Now member can delete admin's shape
                ws_member.send_json({"type": "shape:delete", "ids": ["a1"]})
                assert ws_admin.receive_json() == {
                    "type": "shape:delete",
                    "ids": ["a1"],
                    "senderId": "member-2",
                }

            # When admin leaves, remaining peer is promoted (if still connected)
        with client.websocket_connect(f"/ws/{room_id}?client_id=next-1") as ws_next:
            init_next = ws_next.receive_json()
            assert init_next["adminClientId"] == "next-1"
