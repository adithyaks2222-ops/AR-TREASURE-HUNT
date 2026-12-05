const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const Game = require('../models/Game');
const Team = require('../models/Team');
const TeamMember = require('../models/TeamMember');
const Animal = require('../models/Animal');
const Route = require('../models/Route');
const RouteAllocation = require('../models/RouteAllocation');
const TeamAssignment = require('../models/TeamAssignment');
const User = require('../models/User');
const ActivityLog = require('../models/ActivityLog');
const { acquireGameLock, releaseGameLock } = require('../utils/gameLock');
const { verifyAnimalAsset, isAnimalAssetVerified } = require('../utils/animalAssetValidator');
const {
  emitGameEvent,
  emitTeamEvent,
  revokeUserGameAccess,
} = require('../utils/socketRegistry');

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const createHttpError = (statusCode, message) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
};

const assertValidObjectId = (id, label = 'ID') => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw createHttpError(400, `Invalid ${label}`);
  }
};

const randomToken = (length) => {
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
  }
  return out;
};

const isDeadlinePassed = (deadline) => {
  if (!deadline) return false;
  const d = new Date(deadline);
  if (Number.isNaN(d.getTime())) return false;
  // Date-only values (00:00:00.000Z) stay valid through 23:59:59.999Z of that day
  if (
    d.getUTCHours() === 0 &&
    d.getUTCMinutes() === 0 &&
    d.getUTCSeconds() === 0 &&
    d.getUTCMilliseconds() === 0
  ) {
    const endOfDay = new Date(d.getTime() + 24 * 60 * 60 * 1000 - 1);
    return Date.now() > endOfDay.getTime();
  }
  return Date.now() > d.getTime();
};

const assertGameOpenForRegistration = (game) => {
  if (!game) {
    throw createHttpError(404, 'Game not found');
  }
  if (game.status !== 'REGISTRATION') {
    throw createHttpError(
      409,
      `Registration is closed (game status is ${game.status})`
    );
  }
  if (isDeadlinePassed(game.registrationDeadline)) {
    throw createHttpError(409, 'Game registration deadline has passed');
  }
};

const serializeTeam = async (teamDoc) => {
  const team =
    typeof teamDoc.toObject === 'function' ? teamDoc.toObject() : { ...teamDoc };

  const [members, game] = await Promise.all([
    TeamMember.find({ team: team._id, status: 'ACTIVE' })
      .populate('user', 'name email role')
      .sort({ joinedAt: 1 })
      .lean(),
    Game.findById(team.game).select('name gameId roomCode status configuration').lean(),
  ]);

  let assignedAnimal = null;
  if (team.assignedAnimal) {
    assignedAnimal =
      typeof team.assignedAnimal === 'object' && team.assignedAnimal.name
        ? {
            id: String(team.assignedAnimal._id),
            code: team.assignedAnimal.code || null,
            name: team.assignedAnimal.name,
            previewImagePath: team.assignedAnimal.previewImagePath,
          }
        : await Animal.findById(team.assignedAnimal)
            .select('code name previewImagePath')
            .lean()
            .then((a) =>
              a
                ? {
                    id: String(a._id),
                    code: a.code || null,
                    name: a.name,
                    previewImagePath: a.previewImagePath,
                  }
                : null
            );
  }

  let assignedRoute = null;
  if (team.assignedRoute) {
    const routeDoc =
      typeof team.assignedRoute === 'object' && team.assignedRoute.routeNumber
        ? team.assignedRoute
        : await Route.findById(team.assignedRoute)
            .select('routeNumber name status questions')
            .lean();
    if (routeDoc) {
      assignedRoute = {
        id: String(routeDoc._id),
        routeNumber: routeDoc.routeNumber,
        name: routeDoc.name,
        status: routeDoc.status,
        questionCount: (routeDoc.questions || []).length,
      };
    }
  }

  return {
    id: String(team._id),
    teamCode: team.teamCode || null,
    name: team.name,
    game: game
      ? {
          id: String(game._id),
          gameId: game.gameId,
          name: game.name,
          roomCode: game.roomCode,
          status: game.status,
          maxTeams: game.configuration?.maxTeams ?? 15,
          maxPlayersPerTeam: game.configuration?.maxTeamSize ?? 5,
        }
      : { id: String(team.game) },
    leader: team.leader ? String(team.leader) : null,
    status: team.status,
    registrationStatus: team.registrationStatus,
    registeredAt: team.registeredAt,
    assignedAnimal,
    assignedRoute,
    memberCount: members.length,
    members: members.map((m) => ({
      id: String(m._id),
      userId: String(m.user?._id || m.user),
      name: m.user?.name || 'Unknown',
      email: m.user?.email || '',
      role: m.role,
      joinedAt: m.joinedAt,
    })),
    createdAt: team.createdAt,
  };
};

const normalizePrefixedCode = (value, prefix) => {
  const raw = typeof value === 'string' ? value.trim().toUpperCase() : '';
  if (!raw) return '';
  return raw.startsWith(prefix) ? raw : `${prefix}${raw}`;
};

const validateRoomCode = async (roomCode) => {
  const cleanCode = normalizePrefixedCode(roomCode, 'ROOM-');
  if (!cleanCode) {
    throw createHttpError(400, 'Room code is required');
  }

  const game = await Game.findOne({ roomCode: cleanCode }).lean();
  if (!game) {
    throw createHttpError(404, 'Invalid room code: game not found');
  }

  assertGameOpenForRegistration(game);

  const [currentTeamCount, hasApprovedAllocation] = await Promise.all([
    Team.countDocuments({ game: game._id }),
    RouteAllocation.exists({ game: game._id, status: 'APPROVED' }),
  ]);

  return {
    id: String(game._id),
    gameId: game.gameId,
    name: game.name,
    roomCode: game.roomCode,
    status: game.status,
    gameDate: game.gameDate,
    startTime: game.startTime,
    registrationDeadline: game.registrationDeadline,
    maxTeams: game.configuration?.maxTeams ?? 15,
    maxPlayersPerTeam: game.configuration?.maxTeamSize ?? 5,
    questionsPerTeam: game.configuration?.questionsPerTeam ?? 5,
    currentTeamCount,
    hasApprovedAllocation: Boolean(hasApprovedAllocation),
  };
};

const createTeam = async ({ roomCode, teamName, idempotencyKey }, userId) => {
  const cleanRoom = normalizePrefixedCode(roomCode, 'ROOM-');
  const cleanName = typeof teamName === 'string' ? teamName.trim() : '';
  const cleanIdem =
    typeof idempotencyKey === 'string' && idempotencyKey.trim()
      ? idempotencyKey.trim()
      : null;

  if (!cleanRoom) {
    throw createHttpError(400, 'Room code is required');
  }
  if (!cleanName || cleanName.length < 2 || cleanName.length > 100) {
    throw createHttpError(400, 'Team name must be between 2 and 100 characters');
  }

  const gameLookup = await Game.findOne({ roomCode: cleanRoom }).select('_id').lean();
  if (!gameLookup) {
    throw createHttpError(404, 'Invalid room code: game not found');
  }

  const lock = await acquireGameLock(gameLookup._id, 'CREATE_TEAM');

  try {
    const game = await Game.findById(gameLookup._id).lean();
    assertGameOpenForRegistration(game);

    if (cleanIdem) {
      const existingIdemTeam = await Team.findOne({
        game: game._id,
        idempotencyKey: cleanIdem,
      });
      if (existingIdemTeam) {
        if (String(existingIdemTeam.leader) !== String(userId)) {
          throw createHttpError(409, 'Idempotency key already used by another user');
        }
        return {
          team: await serializeTeam(existingIdemTeam),
          idempotentReplay: true,
        };
      }
    }

    const existingMembership = await TeamMember.findOne({
      game: game._id,
      user: userId,
      status: 'ACTIVE',
    }).lean();
    if (existingMembership) {
      throw createHttpError(409, 'You already belong to an active team in this game');
    }

    const maxTeams = game.configuration?.maxTeams ?? 15;
    const currentTeamCount = await Team.countDocuments({ game: game._id });
    if (currentTeamCount >= maxTeams) {
      throw createHttpError(409, `Maximum team limit (${maxTeams}) reached for this game`);
    }

    const dupName = await Team.exists({ game: game._id, name: cleanName });
    if (dupName) {
      throw createHttpError(409, 'A team with this name already exists in this game');
    }

    const plainJoinCode = randomToken(6);
    const joinCodeHash = await bcrypt.hash(plainJoinCode, 8);

    let team = null;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const teamCode = `TEAM-${randomToken(6)}`;
      try {
        await lock.assertLockActive();
        team = await Team.create({
          teamCode,
          joinCodeHash,
          idempotencyKey: cleanIdem,
          name: cleanName,
          game: game._id,
          leader: userId,
          status: 'WAITING',
          registrationStatus: 'DRAFT',
        });
        break;
      } catch (err) {
        if (err && err.code === 11000 && err.keyPattern?.teamCode && attempt < 5) {
          continue;
        }
        if (err && err.code === 11000) {
          throw createHttpError(409, 'Team creation conflict; please retry');
        }
        throw err;
      }
    }

    let createdMember = null;
    try {
      createdMember = await TeamMember.create({
        team: team._id,
        user: userId,
        game: game._id,
        role: 'LEADER',
        status: 'ACTIVE',
      });
    } catch (memberErr) {
      await Team.deleteOne({ _id: team._id }).catch((rbErr) =>
        console.error('[teamService] Failed to rollback Team after member error:', rbErr.message)
      );
      throw memberErr;
    }

    try {
      await ActivityLog.appendLog({
        game: game._id,
        team: team._id,
        player: userId,
        eventType: 'TEAM_CREATED',
        details: {
          teamCode: team.teamCode,
          teamName: team.name,
        },
      });
    } catch (logErr) {
      try {
        await TeamMember.deleteOne({ _id: createdMember._id });
        await Team.deleteOne({ _id: team._id, registrationStatus: 'DRAFT' });
      } catch (rbErr) {
        console.error('[teamService] Failed to rollback createTeam after ActivityLog error', {
          gameId: String(game._id),
          teamId: String(team._id),
          originalError: logErr.message,
          rollbackError: rbErr.message,
        });
        throw createHttpError(
          500,
          'Team creation logging failed and state recovery also failed; administrator intervention required'
        );
      }
      throw logErr;
    }

    const serialized = await serializeTeam(team);
    emitGameEvent(game._id, 'TEAM_CREATED', {
      gameId: String(game._id),
      teamId: serialized.id,
      teamCode: serialized.teamCode,
      teamName: serialized.name,
    });

    return {
      team: serialized,
      joinCode: plainJoinCode,
      idempotentReplay: false,
    };
  } finally {
    await releaseGameLock(gameLookup._id, lock).catch(() => {});
  }
};

const joinTeam = async ({ teamCode, joinCode }, userId) => {
  const cleanTeamCode = normalizePrefixedCode(teamCode, 'TEAM-');
  const cleanJoinCode = typeof joinCode === 'string' ? joinCode.trim().toUpperCase() : '';

  if (!cleanTeamCode || !cleanJoinCode) {
    throw createHttpError(400, 'teamCode and joinCode are required');
  }

  const teamLookup = await Team.findOne({ teamCode: cleanTeamCode })
    .select('_id game joinCodeHash registrationStatus')
    .lean();

  if (!teamLookup) {
    throw createHttpError(404, 'Team not found');
  }

  const lock = await acquireGameLock(teamLookup.game, 'JOIN_TEAM');

  try {
    const game = await Game.findById(teamLookup.game).lean();
    assertGameOpenForRegistration(game);

    const team = await Team.findById(teamLookup._id).select('+joinCodeHash');
    if (!team) {
      throw createHttpError(404, 'Team not found');
    }

    const codeValid =
      team.joinCodeHash && (await bcrypt.compare(cleanJoinCode, team.joinCodeHash));
    if (!codeValid) {
      throw createHttpError(401, 'Invalid team join code');
    }

    const existingSameTeam = await TeamMember.findOne({
      team: team._id,
      user: userId,
    });

    if (existingSameTeam && existingSameTeam.status === 'ACTIVE') {
      throw createHttpError(409, 'You are already a member of this team');
    }

    const existingOtherTeam = await TeamMember.findOne({
      game: game._id,
      user: userId,
      status: 'ACTIVE',
    }).lean();
    if (existingOtherTeam) {
      throw createHttpError(409, 'You already belong to another team in this game');
    }

    const maxTeamSize = game.configuration?.maxTeamSize ?? 5;
    const currentMemberCount = await TeamMember.countDocuments({
      team: team._id,
      status: 'ACTIVE',
    });
    if (currentMemberCount >= maxTeamSize) {
      throw createHttpError(409, `Team has reached its maximum capacity (${maxTeamSize})`);
    }

    await lock.assertLockActive();

    const prevStatus = existingSameTeam ? existingSameTeam.status : null;
    let savedMember = null;

    if (existingSameTeam) {
      existingSameTeam.status = 'ACTIVE';
      savedMember = await existingSameTeam.save();
    } else {
      savedMember = await TeamMember.create({
        team: team._id,
        user: userId,
        game: game._id,
        role: 'MEMBER',
        status: 'ACTIVE',
      });
    }

    try {
      await ActivityLog.appendLog({
        game: game._id,
        team: team._id,
        player: userId,
        eventType: 'PLAYER_JOINED',
        details: {
          teamCode: team.teamCode,
          teamName: team.name,
        },
      });
    } catch (logErr) {
      try {
        if (prevStatus) {
          await TeamMember.updateOne(
            { _id: savedMember._id, status: 'ACTIVE' },
            { $set: { status: prevStatus } }
          );
        } else {
          await TeamMember.deleteOne({ _id: savedMember._id, status: 'ACTIVE' });
        }
      } catch (rbErr) {
        console.error('[teamService] Failed to rollback joinTeam after ActivityLog error', {
          gameId: String(game._id),
          teamId: String(team._id),
          originalError: logErr.message,
          rollbackError: rbErr.message,
        });
        throw createHttpError(
          500,
          'Join team logging failed and membership recovery also failed'
        );
      }
      throw logErr;
    }

    const serialized = await serializeTeam(team);
    emitTeamEvent(team._id, game._id, 'PLAYER_JOINED', {
      teamId: serialized.id,
      userId: String(userId),
      memberCount: serialized.memberCount,
    });
    emitTeamEvent(team._id, game._id, 'TEAM_MEMBER_CHANGED', {
      gameId: String(game._id),
      teamId: serialized.id,
      action: 'JOINED',
      memberCount: serialized.memberCount,
      newLeaderId: null,
      timestamp: new Date().toISOString(),
    });

    return serialized;
  } finally {
    await releaseGameLock(teamLookup.game, lock).catch(() => {});
  }
};

const listAvailableAnimalsForGame = async (gameId) => {
  assertValidObjectId(gameId, 'game ID');
  const gameExists = await Game.exists({ _id: gameId });
  if (!gameExists) {
    throw createHttpError(404, 'Game not found');
  }

  const [animals, teamsWithAnimals, assignments] = await Promise.all([
    Animal.find({ status: 'AVAILABLE' }).sort({ code: 1, name: 1 }).lean(),
    Team.find({ game: gameId, assignedAnimal: { $ne: null } })
      .select('assignedAnimal')
      .lean(),
    TeamAssignment.find({ game: gameId, status: { $ne: 'REVOKED' } })
      .select('animal')
      .lean(),
  ]);

  const reservedIds = new Set([
    ...teamsWithAnimals.map((t) => String(t.assignedAnimal)),
    ...assignments.map((a) => String(a.animal)),
  ]);

  return animals.map((a) => {
    const assetVerified = isAnimalAssetVerified(a);
    return {
      id: String(a._id),
      code: a.code || null,
      name: a.name,
      description: a.description,
      modelAssetPath: a.modelAssetPath,
      previewImagePath: a.previewImagePath,
      assetVerified,
      isAvailableInGame: !reservedIds.has(String(a._id)) && assetVerified,
    };
  });
};

const assignAnimalToTeam = async (
  teamId,
  { animalId, autoAssign = false, expectedGameId = null },
  actorUser
) => {
  assertValidObjectId(teamId, 'team ID');
  if (expectedGameId !== null && expectedGameId !== undefined) {
    assertValidObjectId(expectedGameId, 'game ID');
  }

  const teamLookup = await Team.findById(teamId).select('_id game leader').lean();
  if (!teamLookup) {
    throw createHttpError(404, 'Team not found');
  }

  if (
    expectedGameId !== null &&
    expectedGameId !== undefined &&
    String(teamLookup.game) !== String(expectedGameId)
  ) {
    throw createHttpError(404, 'Team not found in this game');
  }

  if (
    actorUser.role !== 'ADMIN' &&
    String(teamLookup.leader) !== String(actorUser.id)
  ) {
    throw createHttpError(403, 'Only the team leader or an administrator can assign an animal');
  }

  const lock = await acquireGameLock(teamLookup.game, 'ASSIGN_ANIMAL');

  try {
    const game = await Game.findById(teamLookup.game).lean();
    if (actorUser.role !== 'ADMIN') {
      assertGameOpenForRegistration(game);
    } else if (['ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED'].includes(game.status)) {
      throw createHttpError(
        409,
        `Cannot assign animal while game status is ${game.status}`
      );
    }

    const team = await Team.findById(teamId);
    if (!team) {
      throw createHttpError(404, 'Team not found');
    }

    if (team.registrationStatus === 'REGISTERED') {
      if (animalId && String(team.assignedAnimal) === String(animalId)) {
        return serializeTeam(team);
      }
      throw createHttpError(
        409,
        'Cannot change assigned animal after team registration is completed'
      );
    }

    if (animalId && String(team.assignedAnimal) === String(animalId)) {
      return serializeTeam(team);
    }

    let targetAnimal = null;
    if (autoAssign) {
      const availableList = await listAvailableAnimalsForGame(game._id);
      const firstOpen = availableList.find((a) => a.isAvailableInGame);
      if (!firstOpen) {
        throw createHttpError(409, 'No available animals remain for this game');
      }
      targetAnimal = await Animal.findById(firstOpen.id).lean();
    } else {
      assertValidObjectId(animalId, 'animal ID');
      targetAnimal = await Animal.findOne({ _id: animalId, status: 'AVAILABLE' }).lean();
      if (!targetAnimal) {
        throw createHttpError(404, 'Animal not found or unavailable');
      }
      const assetCheck = verifyAnimalAsset(targetAnimal);
      if (!assetCheck.valid) {
        throw createHttpError(409, assetCheck.reason);
      }
    }

    const takenByTeam = await Team.exists({
      game: game._id,
      assignedAnimal: targetAnimal._id,
      _id: { $ne: team._id },
    });
    if (takenByTeam) {
      throw createHttpError(409, 'This animal is already assigned to another team in this game');
    }

    await lock.assertLockActive();
    const previousAnimal = team.assignedAnimal || null;

    try {
      const updatedTeam = await Team.findOneAndUpdate(
        { _id: team._id, game: game._id, registrationStatus: 'DRAFT' },
        { $set: { assignedAnimal: targetAnimal._id } },
        { returnDocument: 'after' }
      );
      if (!updatedTeam) {
        throw createHttpError(409, 'Team registration state changed concurrently');
      }

      try {
        await ActivityLog.appendLog({
          game: game._id,
          team: team._id,
          player: actorUser.id,
          eventType: 'ANIMAL_ASSIGNED',
          details: {
            animalId: String(targetAnimal._id),
            animalCode: targetAnimal.code || null,
            animalName: targetAnimal.name,
            autoAssigned: Boolean(autoAssign),
          },
        });
      } catch (logErr) {
        try {
          await Team.updateOne(
            {
              _id: team._id,
              assignedAnimal: targetAnimal._id,
              registrationStatus: 'DRAFT',
            },
            { $set: { assignedAnimal: previousAnimal } }
          );
        } catch (rbErr) {
          console.error('[teamService] Failed to rollback assignAnimalToTeam', {
            gameId: String(game._id),
            teamId: String(team._id),
            originalError: logErr.message,
            rollbackError: rbErr.message,
          });
          throw createHttpError(
            500,
            'Animal assignment logging failed and state recovery also failed'
          );
        }
        throw logErr;
      }

      const serialized = await serializeTeam(updatedTeam);
      emitGameEvent(game._id, 'ANIMAL_ASSIGNED', {
        gameId: String(game._id),
        teamId: serialized.id,
        animalName: targetAnimal.name,
      });

      return serialized;
    } catch (err) {
      if (err && err.code === 11000) {
        throw createHttpError(
          409,
          'This animal was just reserved by another team; please choose another'
        );
      }
      throw err;
    }
  } finally {
    await releaseGameLock(teamLookup.game, lock).catch(() => {});
  }
};

const completeTeamRegistration = async (teamId, actorUser) => {
  assertValidObjectId(teamId, 'team ID');

  const teamLookup = await Team.findById(teamId).select('_id game leader').lean();
  if (!teamLookup) {
    throw createHttpError(404, 'Team not found');
  }

  if (
    actorUser.role !== 'ADMIN' &&
    String(teamLookup.leader) !== String(actorUser.id)
  ) {
    throw createHttpError(
      403,
      'Only the team leader or an administrator can complete team registration'
    );
  }

  const lock = await acquireGameLock(teamLookup.game, 'COMPLETE_TEAM_REGISTRATION');

  try {
    const game = await Game.findById(teamLookup.game).lean();
    assertGameOpenForRegistration(game);

    const team = await Team.findById(teamId);
    if (!team) {
      throw createHttpError(404, 'Team not found');
    }

    // Idempotent replay if already registered
    if (team.registrationStatus === 'REGISTERED' && team.assignedRoute) {
      return serializeTeam(team);
    }

    const activeMemberCount = await TeamMember.countDocuments({
      team: team._id,
      status: 'ACTIVE',
    });
    if (activeMemberCount < 1) {
      throw createHttpError(400, 'Team must have at least one active member');
    }

    if (!team.assignedAnimal) {
      throw createHttpError(400, 'Team must select an animal before completing registration');
    }

    const approvedAllocation = await RouteAllocation.findOne({
      game: game._id,
      status: 'APPROVED',
    }).lean();

    if (!approvedAllocation) {
      throw createHttpError(
        409,
        'Cannot complete registration: no approved route allocation exists for this game'
      );
    }

    const allocatedRoutes = await Route.find({
      _id: { $in: approvedAllocation.routes },
      game: game._id,
      status: 'ACTIVE',
    })
      .sort({ routeNumber: 1 })
      .lean();

    if (allocatedRoutes.length === 0) {
      throw createHttpError(409, 'Approved allocation contains no active routes');
    }

    const [assignedTeams, existingAssignments] = await Promise.all([
      Team.find({ game: game._id, assignedRoute: { $ne: null } })
        .select('assignedRoute')
        .lean(),
      TeamAssignment.find({ game: game._id, status: { $ne: 'REVOKED' } })
        .select('route')
        .lean(),
    ]);

    const usedRouteIds = new Set([
      ...assignedTeams.map((t) => String(t.assignedRoute)),
      ...existingAssignments.map((a) => String(a.route)),
    ]);

    const selectedRoute = allocatedRoutes.find((r) => !usedRouteIds.has(String(r._id)));
    if (!selectedRoute) {
      throw createHttpError(409, 'No unassigned approved routes remain for this game');
    }

    await lock.assertLockActive();

    const updatedTeam = await Team.findOneAndUpdate(
      { _id: team._id, game: game._id, registrationStatus: 'DRAFT' },
      {
        $set: {
          assignedRoute: selectedRoute._id,
          registrationStatus: 'REGISTERED',
          registeredAt: new Date(),
          'progress.totalQuestions': (selectedRoute.questions || []).length,
        },
      },
      { returnDocument: 'after' }
    );

    if (!updatedTeam) {
      const reloaded = await Team.findById(team._id);
      if (reloaded && reloaded.registrationStatus === 'REGISTERED') {
        return serializeTeam(reloaded);
      }
      throw createHttpError(409, 'Team registration state changed concurrently');
    }

    try {
      await TeamAssignment.create({
        game: game._id,
        team: team._id,
        route: selectedRoute._id,
        animal: team.assignedAnimal,
        status: 'ASSIGNED',
      });
    } catch (assignErr) {
      await Team.updateOne(
        { _id: team._id, registrationStatus: 'REGISTERED' },
        {
          $set: {
            assignedRoute: null,
            registrationStatus: 'DRAFT',
            registeredAt: null,
            'progress.totalQuestions': 0,
          },
        }
      ).catch((rbErr) =>
        console.error('[teamService] Failed to rollback Team registration:', rbErr.message)
      );
      if (assignErr && assignErr.code === 11000) {
        throw createHttpError(409, 'Route or animal assignment conflict; please retry');
      }
      throw assignErr;
    }

    try {
      await ActivityLog.appendLog({
        game: game._id,
        team: team._id,
        player: actorUser.id,
        eventType: 'ROUTE_ASSIGNED',
        details: {
          routeId: String(selectedRoute._id),
          routeNumber: selectedRoute.routeNumber,
        },
      });

      await ActivityLog.appendLog({
        game: game._id,
        team: team._id,
        player: actorUser.id,
        eventType: 'TEAM_REGISTERED',
        details: {
          teamCode: updatedTeam.teamCode,
          teamName: updatedTeam.name,
          routeNumber: selectedRoute.routeNumber,
        },
      });
    } catch (logErr) {
      try {
        await TeamAssignment.deleteOne({
          team: team._id,
          route: selectedRoute._id,
          status: 'ASSIGNED',
        });
        await Team.updateOne(
          {
            _id: team._id,
            registrationStatus: 'REGISTERED',
            assignedRoute: selectedRoute._id,
          },
          {
            $set: {
              assignedRoute: null,
              registrationStatus: 'DRAFT',
              registeredAt: null,
              'progress.totalQuestions': 0,
            },
          }
        );
      } catch (rbErr) {
        console.error('[teamService] Failed to rollback completeTeamRegistration', {
          gameId: String(game._id),
          teamId: String(team._id),
          routeId: String(selectedRoute._id),
          originalError: logErr.message,
          rollbackError: rbErr.message,
        });
        throw createHttpError(
          500,
          'Registration logging failed and state recovery also failed; administrator intervention required'
        );
      }
      throw logErr;
    }

    const serialized = await serializeTeam(updatedTeam);
    emitGameEvent(game._id, 'ROUTE_ASSIGNED', {
      gameId: String(game._id),
      teamId: serialized.id,
      routeNumber: selectedRoute.routeNumber,
    });
    emitGameEvent(game._id, 'TEAM_REGISTERED', {
      gameId: String(game._id),
      teamId: serialized.id,
      teamName: serialized.name,
      registrationStatus: 'REGISTERED',
    });

    return serialized;
  } finally {
    await releaseGameLock(teamLookup.game, lock).catch(() => {});
  }
};

const getTeamDetails = async (teamId, actorUser) => {
  assertValidObjectId(teamId, 'team ID');
  const team = await Team.findById(teamId);
  if (!team) {
    throw createHttpError(404, 'Team not found');
  }

  if (actorUser.role !== 'ADMIN') {
    const isMember = await TeamMember.exists({
      team: team._id,
      user: actorUser.id,
      status: 'ACTIVE',
    });
    if (!isMember) {
      throw createHttpError(403, 'Forbidden: you are not a member of this team');
    }
  }

  return serializeTeam(team);
};

const getMyTeams = async (userId) => {
  const memberships = await TeamMember.find({ user: userId, status: 'ACTIVE' })
    .select('team')
    .lean();
  const teamIds = memberships.map((m) => m.team);
  if (teamIds.length === 0) return [];

  const teams = await Team.find({ _id: { $in: teamIds } }).sort({ createdAt: -1 });
  return Promise.all(teams.map((t) => serializeTeam(t)));
};

const leaveTeam = async (teamId, userId) => {
  assertValidObjectId(teamId, 'team ID');
  const teamLookup = await Team.findById(teamId).select('_id game leader registrationStatus').lean();
  if (!teamLookup) {
    throw createHttpError(404, 'Team not found');
  }

  const lock = await acquireGameLock(teamLookup.game, 'LEAVE_TEAM');
  try {
    const game = await Game.findById(teamLookup.game).lean();
    assertGameOpenForRegistration(game);

    const team = await Team.findById(teamId);
    if (!team) {
      throw createHttpError(404, 'Team not found');
    }

    const activeMembers = await TeamMember.find({
      team: team._id,
      status: 'ACTIVE',
    }).sort({ joinedAt: 1 });

    const membership = activeMembers.find((m) => String(m.user) === String(userId));
    if (!membership) {
      throw createHttpError(404, 'Active team membership not found');
    }

    if (team.registrationStatus === 'REGISTERED' && activeMembers.length <= 1) {
      throw createHttpError(
        409,
        'Cannot leave a registered team as the last active member'
      );
    }

    const previousRole = membership.role;
    const previousLeader = team.leader;
    let promotedMember = null;

    if (membership.role === 'LEADER') {
      const nextLeader = activeMembers.find((m) => String(m.user) !== String(userId));
      if (nextLeader) {
        promotedMember = nextLeader;
        nextLeader.role = 'LEADER';
        team.leader = nextLeader.user;
      } else {
        team.leader = null;
      }
      membership.role = 'MEMBER';
    }

    membership.status = 'LEFT';

    await lock.assertLockActive();

    await membership.save();
    if (promotedMember) {
      await promotedMember.save();
    }
    if (String(team.leader) !== String(previousLeader)) {
      await team.save();
    }

    try {
      await ActivityLog.appendLog({
        game: game._id,
        team: team._id,
        player: userId,
        eventType: 'PLAYER_LEFT',
        details: { teamCode: team.teamCode },
      });

      if (promotedMember) {
        await ActivityLog.appendLog({
          game: game._id,
          team: team._id,
          player: promotedMember.user,
          eventType: 'TEAM_LEADER_TRANSFERRED',
          details: {
            previousLeader: String(userId),
            newLeader: String(promotedMember.user),
          },
        });
      }
    } catch (logErr) {
      try {
        await TeamMember.updateOne(
          { _id: membership._id, status: 'LEFT' },
          { $set: { status: 'ACTIVE', role: previousRole } }
        );
        if (promotedMember) {
          await TeamMember.updateOne(
            { _id: promotedMember._id, role: 'LEADER' },
            { $set: { role: 'MEMBER' } }
          );
        }
        await Team.updateOne(
          { _id: team._id },
          { $set: { leader: previousLeader } }
        );
      } catch (rbErr) {
        console.error('[teamService] Failed to rollback leaveTeam after ActivityLog error', {
          gameId: String(game._id),
          teamId: String(team._id),
          originalError: logErr.message,
          rollbackError: rbErr.message,
        });
        throw createHttpError(500, 'Leave team logging failed and recovery also failed');
      }
      throw logErr;
    }

    await revokeUserGameAccess(userId, game._id, team._id);

    emitTeamEvent(team._id, game._id, 'PLAYER_LEFT', {
      teamId: String(team._id),
      userId: String(userId),
      newLeaderId: promotedMember ? String(promotedMember.user) : null,
    });
    emitTeamEvent(team._id, game._id, 'TEAM_MEMBER_CHANGED', {
      gameId: String(game._id),
      teamId: String(team._id),
      action: promotedMember ? 'LEADER_TRANSFERRED' : 'LEFT',
      newLeaderId: promotedMember ? String(promotedMember.user) : null,
      timestamp: new Date().toISOString(),
    });

    return {
      left: true,
      teamId: String(team._id),
      newLeaderId: promotedMember ? String(promotedMember.user) : null,
    };
  } finally {
    await releaseGameLock(teamLookup.game, lock).catch(() => {});
  }
};

// --- Admin Team Management ---

const listTeamsForGame = async (gameId) => {
  assertValidObjectId(gameId, 'game ID');
  const gameExists = await Game.exists({ _id: gameId });
  if (!gameExists) {
    throw createHttpError(404, 'Game not found');
  }

  const teams = await Team.find({ game: gameId }).sort({ createdAt: 1 });
  return Promise.all(teams.map((t) => serializeTeam(t)));
};

const adminAssignPlayerToTeam = async (gameId, teamId, { userId, email }, adminId) => {
  assertValidObjectId(gameId, 'game ID');
  assertValidObjectId(teamId, 'team ID');

  let targetUser = null;
  if (userId) {
    assertValidObjectId(userId, 'user ID');
    targetUser = await User.findById(userId).lean();
  } else if (typeof email === 'string' && email.trim()) {
    targetUser = await User.findOne({ email: email.trim().toLowerCase() }).lean();
  } else {
    throw createHttpError(400, 'userId or email is required');
  }

  if (!targetUser || targetUser.status !== 'ACTIVE') {
    throw createHttpError(404, 'Active user not found');
  }

  const lock = await acquireGameLock(gameId, 'ADMIN_ASSIGN_PLAYER');
  try {
    const game = await Game.findById(gameId).lean();
    if (!game) {
      throw createHttpError(404, 'Game not found');
    }
    if (['ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED'].includes(game.status)) {
      throw createHttpError(409, `Cannot modify team membership while game is ${game.status}`);
    }

    const team = await Team.findOne({ _id: teamId, game: gameId });
    if (!team) {
      throw createHttpError(404, 'Team not found in this game');
    }

    const existingSame = await TeamMember.findOne({
      team: team._id,
      user: targetUser._id,
    });
    if (existingSame && existingSame.status === 'ACTIVE') {
      throw createHttpError(409, 'User is already an active member of this team');
    }

    const existingOther = await TeamMember.findOne({
      game: gameId,
      user: targetUser._id,
      status: 'ACTIVE',
    }).lean();
    if (existingOther) {
      throw createHttpError(409, 'User already belongs to another team in this game');
    }

    const maxTeamSize = game.configuration?.maxTeamSize ?? 5;
    const count = await TeamMember.countDocuments({ team: team._id, status: 'ACTIVE' });
    if (count >= maxTeamSize) {
      throw createHttpError(409, `Team has reached its maximum capacity (${maxTeamSize})`);
    }

    await lock.assertLockActive();

    const previousStatus = existingSame ? existingSame.status : null;
    const previousLeader = team.leader;
    let createdMember = null;

    if (existingSame) {
      existingSame.status = 'ACTIVE';
      await existingSame.save();
    } else {
      createdMember = await TeamMember.create({
        team: team._id,
        user: targetUser._id,
        game: gameId,
        role: team.leader ? 'MEMBER' : 'LEADER',
        status: 'ACTIVE',
      });
      if (!team.leader) {
        await Team.updateOne({ _id: team._id }, { $set: { leader: targetUser._id } });
      }
    }

    try {
      await ActivityLog.appendLog({
        game: gameId,
        team: team._id,
        player: adminId,
        eventType: 'PLAYER_JOINED',
        details: {
          assignedByAdmin: String(adminId),
          targetUserId: String(targetUser._id),
        },
      });
    } catch (logErr) {
      try {
        if (existingSame && previousStatus !== null) {
          await TeamMember.updateOne(
            { _id: existingSame._id, status: 'ACTIVE' },
            { $set: { status: previousStatus } }
          );
        } else if (createdMember) {
          await TeamMember.deleteOne({ _id: createdMember._id });
          if (!previousLeader) {
            await Team.updateOne(
              { _id: team._id, leader: targetUser._id },
              { $set: { leader: null } }
            );
          }
        }
      } catch (rollbackErr) {
        console.error(
          'CRITICAL: Failed to roll back adminAssignPlayerToTeam after ActivityLog failure:',
          rollbackErr
        );
      }
      throw createHttpError(500, 'Failed to record player assignment log', {
        cause: logErr.message,
      });
    }

    const serialized = await serializeTeam(team);
    emitTeamEvent(team._id, gameId, 'PLAYER_JOINED', {
      teamId: serialized.id,
      userId: String(targetUser._id),
      memberCount: serialized.memberCount,
    });
    emitTeamEvent(team._id, gameId, 'TEAM_MEMBER_CHANGED', {
      gameId: String(gameId),
      teamId: serialized.id,
      action: 'JOINED',
      memberCount: serialized.memberCount,
      newLeaderId: null,
      timestamp: new Date().toISOString(),
    });

    return serialized;
  } finally {
    await releaseGameLock(gameId, lock).catch(() => {});
  }
};

const adminRemovePlayerFromTeam = async (gameId, teamId, targetUserId, adminId) => {
  assertValidObjectId(gameId, 'game ID');
  assertValidObjectId(teamId, 'team ID');
  assertValidObjectId(targetUserId, 'user ID');

  const lock = await acquireGameLock(gameId, 'ADMIN_REMOVE_PLAYER');
  try {
    const game = await Game.findById(gameId).lean();
    if (!game) {
      throw createHttpError(404, 'Game not found');
    }
    if (['ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED'].includes(game.status)) {
      throw createHttpError(409, `Cannot modify team membership while game is ${game.status}`);
    }

    const team = await Team.findOne({ _id: teamId, game: gameId });
    if (!team) {
      throw createHttpError(404, 'Team not found in this game');
    }

    const activeMembers = await TeamMember.find({
      team: team._id,
      status: 'ACTIVE',
    }).sort({ joinedAt: 1 });

    const membership = activeMembers.find(
      (m) => String(m.user) === String(targetUserId)
    );
    if (!membership) {
      throw createHttpError(404, 'Active team membership not found');
    }

    if (team.registrationStatus === 'REGISTERED' && activeMembers.length <= 1) {
      throw createHttpError(
        409,
        'Cannot remove the last active member from a registered team'
      );
    }

    const previousRole = membership.role;
    const previousLeader = team.leader;
    let promotedMember = null;

    if (membership.role === 'LEADER') {
      const nextLeader = activeMembers.find(
        (m) => String(m.user) !== String(targetUserId)
      );
      if (nextLeader) {
        promotedMember = nextLeader;
        nextLeader.role = 'LEADER';
        team.leader = nextLeader.user;
      } else {
        team.leader = null;
      }
      membership.role = 'MEMBER';
    }

    membership.status = 'REMOVED';

    await lock.assertLockActive();

    await membership.save();
    if (promotedMember) {
      await promotedMember.save();
    }
    if (String(team.leader) !== String(previousLeader)) {
      await team.save();
    }

    try {
      await ActivityLog.appendLog({
        game: gameId,
        team: team._id,
        player: adminId,
        eventType: 'PLAYER_LEFT',
        details: {
          removedByAdmin: String(adminId),
          targetUserId: String(targetUserId),
        },
      });

      if (promotedMember) {
        await ActivityLog.appendLog({
          game: gameId,
          team: team._id,
          player: adminId,
          eventType: 'TEAM_LEADER_TRANSFERRED',
          details: {
            previousLeader: String(targetUserId),
            newLeader: String(promotedMember.user),
            transferredByAdmin: String(adminId),
          },
        });
      }
    } catch (logErr) {
      try {
        await TeamMember.updateOne(
          { _id: membership._id, status: 'REMOVED' },
          { $set: { status: 'ACTIVE', role: previousRole } }
        );
        if (promotedMember) {
          await TeamMember.updateOne(
            { _id: promotedMember._id, role: 'LEADER' },
            { $set: { role: 'MEMBER' } }
          );
        }
        await Team.updateOne(
          { _id: team._id },
          { $set: { leader: previousLeader } }
        );
      } catch (rbErr) {
        console.error('[teamService] Failed to rollback adminRemovePlayerFromTeam', {
          gameId: String(gameId),
          teamId: String(team._id),
          originalError: logErr.message,
          rollbackError: rbErr.message,
        });
        throw createHttpError(500, 'Remove player logging failed and recovery also failed');
      }
      throw logErr;
    }

    await revokeUserGameAccess(targetUserId, gameId, team._id);

    const serialized = await serializeTeam(team);
    emitTeamEvent(team._id, gameId, 'PLAYER_LEFT', {
      teamId: serialized.id,
      userId: String(targetUserId),
      memberCount: serialized.memberCount,
      newLeaderId: promotedMember ? String(promotedMember.user) : null,
    });
    emitTeamEvent(team._id, gameId, 'TEAM_MEMBER_CHANGED', {
      gameId: String(gameId),
      teamId: serialized.id,
      action: promotedMember ? 'LEADER_TRANSFERRED' : 'REMOVED',
      memberCount: serialized.memberCount,
      newLeaderId: promotedMember ? String(promotedMember.user) : null,
      timestamp: new Date().toISOString(),
    });

    return serialized;
  } finally {
    await releaseGameLock(gameId, lock).catch(() => {});
  }
};

module.exports = {
  validateRoomCode,
  createTeam,
  joinTeam,
  listAvailableAnimalsForGame,
  assignAnimalToTeam,
  completeTeamRegistration,
  getTeamDetails,
  getMyTeams,
  leaveTeam,
  listTeamsForGame,
  adminAssignPlayerToTeam,
  adminRemovePlayerFromTeam,
};
