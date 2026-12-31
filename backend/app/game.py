from __future__ import annotations

from dataclasses import dataclass, field
import random
from typing import Any, Literal
import uuid

WIN_LINES: tuple[tuple[int, int, int], ...] = (
    (0, 1, 2),
    (3, 4, 5),
    (6, 7, 8),
    (0, 3, 6),
    (1, 4, 7),
    (2, 5, 8),
    (0, 4, 8),
    (2, 4, 6),
)

BS_GRID_SIZE = 8
BS_FLEET_SIZES: tuple[int, ...] = (4, 3, 3, 2)
BS_FLEET_NAMES: tuple[str, ...] = ("Carrier", "Cruiser", "Sub", "Patrol")


def check_winner(board: list[str]) -> tuple[Literal["X", "O"] | None, list[int] | None]:
    for a, b, c in WIN_LINES:
        mark = board[a]
        if mark in ("X", "O") and mark == board[b] and mark == board[c]:
            return mark, [a, b, c]  # type: ignore[return-value]
    return None, None


def _can_player_still_win(board: list[str], symbol: str, opponent: str, moves_left: int) -> bool:
    if moves_left <= 0:
        return False
    for a, b, c in WIN_LINES:
        line = (board[a], board[b], board[c])
        if opponent in line:
            continue
        needed = sum(1 for cell in line if cell != symbol)
        if needed <= moves_left:
            return True
    return False


def is_stalemate_imminent(board: list[str], next_turn: Literal["X", "O"]) -> bool:
    empty_count = sum(1 for cell in board if cell == "")
    if empty_count == 0:
        return True
    other: Literal["X", "O"] = "O" if next_turn == "X" else "X"
    moves_next = (empty_count + 1) // 2
    moves_other = empty_count // 2
    next_can_win = _can_player_still_win(board, next_turn, other, moves_next)
    other_can_win = _can_player_still_win(board, other, next_turn, moves_other)
    return not next_can_win and not other_can_win


@dataclass
class TicTacToeState:
    x: float
    y: float
    game_id: str = field(default_factory=lambda: str(uuid.uuid4()))
    board: list[str] = field(default_factory=lambda: [""] * 9)
    turn: Literal["X", "O"] = "X"
    player_x: str | None = None
    player_o: str | None = None
    score_x: int = 0
    score_o: int = 0
    round_status: Literal["playing", "win", "stalemate"] = "playing"
    winner: Literal["X", "O"] | None = None
    win_line: list[int] | None = None
    round_gen: int = 0

    def reset_round(self) -> None:
        self.board = [""] * 9
        self.turn = "X"
        self.player_x = None
        self.player_o = None
        self.round_status = "playing"
        self.winner = None
        self.win_line = None
        self.round_gen += 1

    def to_dict(self, viewer_id: str | None = None) -> dict[str, Any]:
        del viewer_id
        return {
            "gameId": self.game_id,
            "gameType": "tictactoe",
            "x": self.x,
            "y": self.y,
            "board": list(self.board),
            "turn": self.turn,
            "playerX": self.player_x,
            "playerO": self.player_o,
            "scoreX": self.score_x,
            "scoreO": self.score_o,
            "roundStatus": self.round_status,
            "winner": self.winner,
            "winLine": list(self.win_line) if self.win_line is not None else None,
        }


def compute_ship_cells(
    start_cell: int,
    length: int,
    orientation: Literal["H", "V"],
) -> list[int] | None:
    """Return sorted grid indices for a ship placement or None if out of bounds."""
    if start_cell < 0 or start_cell >= BS_GRID_SIZE * BS_GRID_SIZE:
        return None
    row, col = divmod(start_cell, BS_GRID_SIZE)
    if orientation == "H":
        if col + length > BS_GRID_SIZE:
            return None
        return [row * BS_GRID_SIZE + (col + offset) for offset in range(length)]
    if row + length > BS_GRID_SIZE:
        return None
    return [(row + offset) * BS_GRID_SIZE + col for offset in range(length)]


def generate_random_fleet() -> list[list[int]]:
    """Place all ships in BS_FLEET_SIZES without overlap on the 8x8 grid."""
    for _ in range(200):
        occupied: set[int] = set()
        ships: list[list[int]] = []
        ok = True
        for length in BS_FLEET_SIZES:
            candidates: list[list[int]] = []
            for start in range(BS_GRID_SIZE * BS_GRID_SIZE):
                for orient in ("H", "V"):
                    cells = compute_ship_cells(start, length, orient)
                    if cells is not None and not any(c in occupied for c in cells):
                        candidates.append(cells)
            if not candidates:
                ok = False
                break
            chosen = random.choice(candidates)
            ships.append(chosen)
            occupied.update(chosen)
        if ok:
            return ships
    raise RuntimeError("Failed to generate random Battleships fleet")


def _empty_fleet() -> list[list[int]]:
    return [[] for _ in BS_FLEET_SIZES]


def _all_ships_placed(ships: list[list[int]]) -> bool:
    return len(ships) == len(BS_FLEET_SIZES) and all(
        len(ship) == BS_FLEET_SIZES[idx] for idx, ship in enumerate(ships)
    )


def _sunk_ship_indices_and_cells(
    ships: list[list[int]],
    shots_against: list[int],
) -> tuple[list[int], list[list[int]]]:
    shot_set = set(shots_against)
    indices: list[int] = []
    sunk_cells: list[list[int]] = []
    for idx, ship in enumerate(ships):
        if ship and all(cell in shot_set for cell in ship):
            indices.append(idx)
            sunk_cells.append(list(ship))
    return indices, sunk_cells


def _shot_hits(ships: list[list[int]], shots_against: list[int]) -> list[int]:
    occupied = {cell for ship in ships for cell in ship}
    return [cell for cell in shots_against if cell in occupied]


def _all_ships_sunk(ships: list[list[int]], shots_against: list[int]) -> bool:
    if not _all_ships_placed(ships):
        return False
    shot_set = set(shots_against)
    return all(cell in shot_set for ship in ships for cell in ship)


@dataclass
class BattleshipsState:
    x: float
    y: float
    game_id: str = field(default_factory=lambda: str(uuid.uuid4()))
    phase: Literal["setup", "playing", "win"] = "setup"
    turn: Literal["R", "B"] = "R"
    player_red: str | None = None
    player_blue: str | None = None
    red_ships: list[list[int]] = field(default_factory=_empty_fleet)
    blue_ships: list[list[int]] = field(default_factory=_empty_fleet)
    red_ready: bool = False
    blue_ready: bool = False
    red_shots: list[int] = field(default_factory=list)
    blue_shots: list[int] = field(default_factory=list)
    score_red: int = 0
    score_blue: int = 0
    winner: Literal["R", "B"] | None = None
    last_shot_info: str | None = None
    round_gen: int = 0

    def role_for_client(self, client_id: str) -> Literal["R", "B"] | None:
        if self.player_red == client_id:
            return "R"
        if self.player_blue == client_id:
            return "B"
        return None

    def ensure_seat(self, client_id: str) -> Literal["R", "B"] | None:
        role = self.role_for_client(client_id)
        if role is not None:
            return role
        if self.phase != "setup":
            return None
        if self.player_red is None:
            self.player_red = client_id
            return "R"
        if self.player_blue is None:
            self.player_blue = client_id
            return "B"
        return None

    def get_ships(self, role: Literal["R", "B"]) -> list[list[int]]:
        return self.red_ships if role == "R" else self.blue_ships

    def is_ready(self, role: Literal["R", "B"]) -> bool:
        return self.red_ready if role == "R" else self.blue_ready

    def set_ready(self, role: Literal["R", "B"], value: bool) -> None:
        if role == "R":
            self.red_ready = value
        else:
            self.blue_ready = value

    def place_ship(
        self,
        role: Literal["R", "B"],
        ship_index: int,
        start_cell: int,
        orientation: Literal["H", "V"],
    ) -> bool:
        if self.phase != "setup" or self.is_ready(role):
            return False
        if ship_index < 0 or ship_index >= len(BS_FLEET_SIZES):
            return False
        cells = compute_ship_cells(start_cell, BS_FLEET_SIZES[ship_index], orientation)
        if cells is None:
            return False
        fleet = self.get_ships(role)
        occupied = {
            cell
            for idx, ship in enumerate(fleet)
            if idx != ship_index
            for cell in ship
        }
        if any(cell in occupied for cell in cells):
            return False
        fleet[ship_index] = cells
        return True

    def remove_ship(self, role: Literal["R", "B"], ship_index: int) -> bool:
        if self.phase != "setup" or self.is_ready(role):
            return False
        if ship_index < 0 or ship_index >= len(BS_FLEET_SIZES):
            return False
        fleet = self.get_ships(role)
        if not fleet[ship_index]:
            return False
        fleet[ship_index] = []
        return True

    def randomize_fleet(self, role: Literal["R", "B"]) -> bool:
        if self.phase != "setup" or self.is_ready(role):
            return False
        fleet = generate_random_fleet()
        if role == "R":
            self.red_ships = fleet
        else:
            self.blue_ships = fleet
        return True

    def lock_ready(self, role: Literal["R", "B"], ready: bool) -> bool:
        if self.phase != "setup":
            return False
        if ready and not _all_ships_placed(self.get_ships(role)):
            return False
        if self.is_ready(role) == ready:
            return False
        self.set_ready(role, ready)
        if self.red_ready and self.blue_ready:
            self.phase = "playing"
            self.turn = "R"
            self.last_shot_info = "Battle started — Red fires first"
        return True

    def fire_shot(self, client_id: str, cell: int) -> tuple[bool, bool]:
        """Fire at opponent's cell. Returns (changed, won)."""
        if self.phase != "playing":
            return False, False
        if cell < 0 or cell >= BS_GRID_SIZE * BS_GRID_SIZE:
            return False, False
        role = self.role_for_client(client_id)
        if role != self.turn:
            return False, False

        shots = self.red_shots if role == "R" else self.blue_shots
        if cell in shots:
            return False, False
        shots.append(cell)

        target_ships = self.blue_ships if role == "R" else self.red_ships
        actor_label = "Red" if role == "R" else "Blue"
        hit_ship_idx: int | None = None
        for idx, ship in enumerate(target_ships):
            if cell in ship:
                hit_ship_idx = idx
                break

        if hit_ship_idx is None:
            self.last_shot_info = f"{actor_label} missed"
            self.turn = "B" if role == "R" else "R"
            return True, False

        shot_set = set(shots)
        hit_ship = target_ships[hit_ship_idx]
        sunk_ship = all(c in shot_set for c in hit_ship)
        ship_name = BS_FLEET_NAMES[hit_ship_idx]

        if _all_ships_sunk(target_ships, shots):
            self.last_shot_info = f"{actor_label} sunk {ship_name}!"
            self.phase = "win"
            self.winner = role
            if role == "R":
                self.score_red += 1
            else:
                self.score_blue += 1
            return True, True

        # Hit/sink grants the shooter another shot; only misses switch turns.
        self.last_shot_info = (
            f"{actor_label} sunk {ship_name}!"
            if sunk_ship
            else f"{actor_label} scored a hit!"
        )
        return True, False

    def handle_disconnect(self, client_id: str) -> bool:
        changed = False
        if self.player_red == client_id:
            self.player_red = None
            if self.phase == "setup":
                self.red_ships = _empty_fleet()
                self.red_ready = False
            changed = True
        if self.player_blue == client_id:
            self.player_blue = None
            if self.phase == "setup":
                self.blue_ships = _empty_fleet()
                self.blue_ready = False
            changed = True
        return changed

    def reset_round(self) -> None:
        self.phase = "setup"
        self.turn = "R"
        self.player_red = None
        self.player_blue = None
        self.red_ships = _empty_fleet()
        self.blue_ships = _empty_fleet()
        self.red_ready = False
        self.blue_ready = False
        self.red_shots = []
        self.blue_shots = []
        self.winner = None
        self.last_shot_info = None
        self.round_gen += 1

    def to_dict(self, viewer_id: str | None = None) -> dict[str, Any]:
        reveal_all = self.phase == "win"
        is_red = viewer_id is not None and viewer_id == self.player_red
        is_blue = viewer_id is not None and viewer_id == self.player_blue

        visible_red_ships = (
            [list(ship) for ship in self.red_ships] if (reveal_all or is_red) else []
        )
        visible_blue_ships = (
            [list(ship) for ship in self.blue_ships] if (reveal_all or is_blue) else []
        )
        red_sunk_indices, red_sunk_ships = _sunk_ship_indices_and_cells(
            self.red_ships,
            self.blue_shots,
        )
        blue_sunk_indices, blue_sunk_ships = _sunk_ship_indices_and_cells(
            self.blue_ships,
            self.red_shots,
        )

        return {
            "gameId": self.game_id,
            "gameType": "battleships",
            "x": self.x,
            "y": self.y,
            "gridSize": BS_GRID_SIZE,
            "fleetSizes": list(BS_FLEET_SIZES),
            "phase": self.phase,
            "turn": self.turn,
            "playerRed": self.player_red,
            "playerBlue": self.player_blue,
            "redReady": self.red_ready,
            "blueReady": self.blue_ready,
            "redShips": visible_red_ships,
            "blueShips": visible_blue_ships,
            "redSunkShips": red_sunk_ships,
            "blueSunkShips": blue_sunk_ships,
            "redSunkIndices": red_sunk_indices,
            "blueSunkIndices": blue_sunk_indices,
            "redShots": list(self.red_shots),
            "blueShots": list(self.blue_shots),
            "redHits": _shot_hits(self.blue_ships, self.red_shots),
            "blueHits": _shot_hits(self.red_ships, self.blue_shots),
            "scoreRed": self.score_red,
            "scoreBlue": self.score_blue,
            "winner": self.winner,
            "lastShotInfo": self.last_shot_info,
        }
