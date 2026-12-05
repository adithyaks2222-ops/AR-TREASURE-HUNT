# Game Management & Admin Dashboard

This document describes the Phase 4 backend game management architecture for **AR Treasure Hunt**.

## 1. Game Schema Extensions

`server/models/Game.js` (`games` collection) stores:
- `gameId`: Unique server-generated identifier (`GAME-YYYY-NNN`), `sparse: true` for backwards compatibility with minimal schema unit tests.
- `roomCode`: Unique server-generated room code (`ROOM-XXXXXX`).
- `name`, `description`: Game title and description.
- `status`: `DRAFT`, `REGISTRATION`, `READY`, `ACTIVE`, `PAUSED`, `COMPLETED`, `CANCELLED`.
- `gameDate`, `startTime` (`HH:MM`), `registrationDeadline`.
- `configuration`: `maxTeams`, `maxTeamSize` (exposed as `maxPlayersPerTeam`), `questionsPerTeam`, `timeLimitMinutes` (exposed as `duration`), `defaultRadiusMeters`, `allowHints`.
- `admin`: Reference to `User`.
- Lifecycle timestamps: `startedAt`, `pausedAt`, `resumedAt`, `completedAt`, `cancelledAt`, `endedAt`.
- `activitySequence`: Monotonically incremented atomic counter for `ActivityLog`.

## 2. Identifier Generation

- `gameId` (`GAME-YYYY-001`, incrementing per year) and `roomCode` (`ROOM-XXXXXX` using `crypto.randomInt`) are generated exclusively on the server in `server/services/gameService.js`.
- Client-supplied `gameId` or `roomCode` fields are ignored.
- Duplicate key (`E11000`) collisions trigger automatic retries (up to 5 attempts).

## 3. API Endpoints

All endpoints require `protect` (valid JWT) and `authorizeRoles('ADMIN')`, plus `verifyCsrf` on state-changing requests.

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/api/games/stats` | Database-backed overview statistics (`totalGames`, `activeGames`, `totalTeams`, `activeTeams`, `completedTeams`, `totalPlayers`, `questionBankCount`) |
| `POST` | `/api/games` | Create a game in `DRAFT` or `REGISTRATION` status |
| `GET` | `/api/games` | List games with `search`, `status`, `page`, and `limit` |
| `GET` | `/api/games/:gameId` | Retrieve game details by MongoDB `_id` |
| `PUT` | `/api/games/:gameId` | Update editable game fields (enforces status-based editing locks) |
| `GET` | `/api/games/:gameId/activity` | Retrieve recent `ActivityLog` entries for the game |
| `POST` | `/api/games/:gameId/open-registration` | Transition `DRAFT -> REGISTRATION` |
| `POST` | `/api/games/:gameId/ready` | Transition `REGISTRATION -> READY` |
| `POST` | `/api/games/:gameId/start` | Transition `READY -> ACTIVE` |
| `POST` | `/api/games/:gameId/pause` | Transition `ACTIVE -> PAUSED` |
| `POST` | `/api/games/:gameId/resume` | Transition `PAUSED -> ACTIVE` |
| `POST` | `/api/games/:gameId/complete` | Transition `ACTIVE -> COMPLETED` |
| `POST` | `/api/games/:gameId/cancel` | Transition `DRAFT \| REGISTRATION \| READY \| PAUSED -> CANCELLED` |

## 4. Editing Rules

- `DRAFT`: All configuration and schedule fields are editable.
- `REGISTRATION`: Only `name`, `description`, `registrationDeadline` (`<= gameDate`), `maxTeams` (`>= registeredTeams`), and `duration` are editable. `maxPlayersPerTeam`, `questionsPerTeam`, `gameDate`, and `startTime` are locked.
- `READY`, `ACTIVE`, `PAUSED`: Configuration is locked.
- `COMPLETED`, `CANCELLED`: Read-only.
- Generic `PUT /api/games/:gameId` rejects status changes; transitions must use the dedicated lifecycle endpoints.

## 5. Activity Logging

Administrative actions log immutable entries via `ActivityLog.appendLog(...)`:
- `GAME_CREATED`, `GAME_UPDATED`, `GAME_STARTED`, `GAME_PAUSED`, `GAME_RESUMED`, `GAME_COMPLETED`, `GAME_CANCELLED`.
- Logging errors are propagated rather than silently ignored.

## 6. Running Verification Tests

```bash
cd server
node utils/verifyGameManagement.js
```

## 7. Known Limitations

- `startGame` (`READY -> ACTIVE`) does not yet enforce route allocation or minimum team count prerequisites; those checks will be plugged into the Phase 5/6 lifecycle hook.
- Overview stats (`totalTeams`, `questionBankCount`, etc.) reflect `0` until Phase 5/6 team and question management modules populate those collections.
- Lifecycle transitions use an atomic conditional `findOneAndUpdate({ _id, status: previousStatus })` with a best-effort compensating rollback if `ActivityLog.appendLog()` fails; on standalone MongoDB without a replica set, a simultaneous process crash during rollback could still leave the status and log out of sync.
