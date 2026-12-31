from __future__ import annotations

from fastapi.testclient import TestClient

from app.game import is_stalemate_imminent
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


def test_early_stalemate_detection() -> None:
    # 2 empty cells (7, 8), O to move -> O gets 1 move, X gets 1 move; neither can win
    board = [
        "X", "X", "O",
        "O", "O", "X",
        "X", "",  "",
    ]
    assert is_stalemate_imminent(board, "O") is True

    # Winnable board (X can win on 8 via 0-4-8)
    winnable = [
        "X", "O", "O",
        "O", "X", "X",
        "O", "", "",
    ]
    assert is_stalemate_imminent(winnable, "X") is False


def test_tictactoe_turns_win_and_discard() -> None:
    room_id = "test-room-ttt"
    with TestClient(app) as client:
        with (
            client.websocket_connect(f"/ws/{room_id}?client_id=admin-1") as ws_a,
            client.websocket_connect(f"/ws/{room_id}?client_id=peer-2") as ws_b,
        ):
            assert ws_a.receive_json()["game"] is None
            assert ws_b.receive_json()["game"] is None
            assert ws_a.receive_json()["type"] == "peer:joined"

            # Non-admin cannot start
            ws_b.send_json({"type": "game:start", "gameType": "tictactoe", "x": 100, "y": 200})
            assert ws_b.receive_json()["type"] == "error"

            # Admin starts Tic-Tac-Toe
            ws_a.send_json({"type": "game:start", "gameType": "tictactoe", "x": 100, "y": 200})
            g_a = ws_a.receive_json()
            g_b = ws_b.receive_json()
            assert g_a["type"] == "game:state"
            assert g_a["game"]["turn"] == "X"
            assert g_b["game"]["x"] == 100

            # Admin plays X at cell 0
            ws_a.send_json({"type": "game:move", "cell": 0})
            m1_a = ws_a.receive_json()
            m1_b = ws_b.receive_json()
            assert m1_a["game"]["board"][0] == "X"
            assert m1_b["game"]["turn"] == "O"

            # Same player cannot play O (ignored)
            ws_a.send_json({"type": "game:move", "cell": 3})

            # Peer plays O at cell 3
            ws_b.send_json({"type": "game:move", "cell": 3})
            m2_a = ws_a.receive_json()
            assert m2_a["game"]["board"][3] == "O"
            assert m2_a["game"]["playerO"] == "peer-2"
            assert ws_b.receive_json()["game"]["turn"] == "X"

            # Finish X win along top row (0, 1, 2)
            ws_a.send_json({"type": "game:move", "cell": 1})
            assert ws_a.receive_json()["game"]["turn"] == "O"
            assert ws_b.receive_json()["game"]["turn"] == "O"

            ws_b.send_json({"type": "game:move", "cell": 4})
            assert ws_a.receive_json()["game"]["turn"] == "X"
            assert ws_b.receive_json()["game"]["turn"] == "X"

            ws_a.send_json({"type": "game:move", "cell": 2})
            win_a = ws_a.receive_json()
            win_b = ws_b.receive_json()
            assert win_a["game"]["roundStatus"] == "win"
            assert win_a["game"]["winner"] == "X"
            assert win_a["game"]["scoreX"] == 1
            assert win_b["game"]["winLine"] == [0, 1, 2]

            # Non-admin cannot discard
            ws_b.send_json({"type": "game:discard"})
            assert ws_b.receive_json()["type"] == "error"

            # Admin discards game
            ws_a.send_json({"type": "game:discard"})
            assert ws_a.receive_json() == {"type": "game:state", "game": None}
            assert ws_b.receive_json() == {"type": "game:state", "game": None}


def test_battleships_setup_privacy_turns_and_win() -> None:
    room_id = "test-room-bs"
    with TestClient(app) as client:
        with (
            client.websocket_connect(f"/ws/{room_id}?client_id=admin-1") as ws_red,
            client.websocket_connect(f"/ws/{room_id}?client_id=peer-2") as ws_blue,
            client.websocket_connect(f"/ws/{room_id}?client_id=spec-3") as ws_spec,
        ):
            assert ws_red.receive_json()["game"] is None
            assert ws_blue.receive_json()["game"] is None
            assert ws_spec.receive_json()["game"] is None
            # Drain peer:joined notifications
            assert ws_red.receive_json()["type"] == "peer:joined"
            assert ws_red.receive_json()["type"] == "peer:joined"
            assert ws_blue.receive_json()["type"] == "peer:joined"

            # Admin starts Battleships
            ws_red.send_json({"type": "game:start", "gameType": "battleships", "x": 50, "y": 80})
            s_red = ws_red.receive_json()["game"]
            s_blue = ws_blue.receive_json()["game"]
            s_spec = ws_spec.receive_json()["game"]
            assert s_red["gameType"] == "battleships"
            assert s_red["phase"] == "setup"
            assert s_blue["gridSize"] == 8
            assert s_spec["fleetSizes"] == [4, 3, 3, 2]

            # Red randomizes fleet -> Red sees own ships, Blue & Spec do not
            ws_red.send_json({"type": "game:bs_action", "action": "randomize"})
            g_red = ws_red.receive_json()["game"]
            g_blue = ws_blue.receive_json()["game"]
            g_spec = ws_spec.receive_json()["game"]
            assert g_red["playerRed"] == "admin-1"
            assert len(g_red["redShips"]) == 4
            assert all(len(s) > 0 for s in g_red["redShips"])
            assert g_blue["redShips"] == []
            assert g_spec["redShips"] == []

            # Blue manually places ships cleanly (rows 0..3)
            blue_placements = [
                (0, 0, "H"),   # 0,1,2,3
                (1, 8, "H"),   # 8,9,10
                (2, 16, "H"),  # 16,17,18
                (3, 24, "H"),  # 24,25
            ]
            for ship_idx, start_cell, orient in blue_placements:
                ws_blue.send_json(
                    {
                        "type": "game:bs_action",
                        "action": "place",
                        "shipIndex": ship_idx,
                        "startCell": start_cell,
                        "orientation": orient,
                    }
                )
                ws_red.receive_json()
                g_blue = ws_blue.receive_json()["game"]
                ws_spec.receive_json()
            assert g_blue["playerBlue"] == "peer-2"
            assert g_blue["blueShips"][0] == [0, 1, 2, 3]

            # Ready both players
            ws_red.send_json({"type": "game:bs_action", "action": "ready"})
            ws_red.receive_json()
            ws_blue.receive_json()
            ws_spec.receive_json()

            ws_blue.send_json({"type": "game:bs_action", "action": "ready"})
            p_red = ws_red.receive_json()["game"]
            p_blue = ws_blue.receive_json()["game"]
            p_spec = ws_spec.receive_json()["game"]
            assert p_red["phase"] == "playing"
            assert p_red["turn"] == "R"
            assert p_blue["redShips"] == []
            assert p_spec["blueShips"] == []

            # 1) Miss shifts the turn: Red misses on empty cell 63 -> Blue's turn
            red_empty_cells = [
                c for c in range(64) if c not in {x for s in g_red["redShips"] for x in s}
            ]
            ws_red.send_json({"type": "game:bs_action", "action": "fire", "cell": 63})
            miss_r = ws_red.receive_json()["game"]
            miss_b = ws_blue.receive_json()["game"]
            ws_spec.receive_json()
            assert miss_r["turn"] == "B"
            assert miss_b["lastShotInfo"] == "Red missed"

            # Blue misses -> turn shifts back to Red
            ws_blue.send_json(
                {"type": "game:bs_action", "action": "fire", "cell": red_empty_cells[0]}
            )
            ws_red.receive_json()
            miss_back = ws_blue.receive_json()["game"]
            ws_spec.receive_json()
            assert miss_back["turn"] == "R"
            assert miss_back["lastShotInfo"] == "Blue missed"

            # 2) Hits keep the turn with Red until all 12 ship cells are sunk
            blue_targets = [0, 1, 2, 3, 8, 9, 10, 16, 17, 18, 24, 25]
            for idx, b_cell in enumerate(blue_targets):
                ws_red.send_json({"type": "game:bs_action", "action": "fire", "cell": b_cell})
                st_red = ws_red.receive_json()["game"]
                st_blue = ws_blue.receive_json()["game"]
                st_spec = ws_spec.receive_json()["game"]
                if idx < len(blue_targets) - 1:
                    assert b_cell in st_red["redHits"]
                    assert st_red["phase"] == "playing"
                    assert st_red["turn"] == "R"
                    assert st_blue["turn"] == "R"
                    # Out-of-turn shot by Blue is ignored while Red keeps bonus turn
                    ws_blue.send_json(
                        {"type": "game:bs_action", "action": "fire", "cell": red_empty_cells[1]}
                    )
                else:
                    # Final hit: Red wins, score increments, both fleets revealed to everyone
                    assert st_red["phase"] == "win"
                    assert st_red["winner"] == "R"
                    assert st_red["scoreRed"] == 1
                    assert st_red["blueSunkIndices"] == [0, 1, 2, 3]
                    assert len(st_blue["redShips"]) == 4
                    assert len(st_spec["blueShips"]) == 4
