const teamService = require('../services/teamService');

const validateRoom = async (req, res, next) => {
  try {
    const game = await teamService.validateRoomCode(req.body?.roomCode);
    return res.status(200).json({ success: true, game });
  } catch (error) {
    return next(error);
  }
};

const createTeam = async (req, res, next) => {
  try {
    const idempotencyKey =
      req.headers['idempotency-key'] || req.body?.idempotencyKey;
    const result = await teamService.createTeam(
      {
        roomCode: req.body?.roomCode,
        teamName: req.body?.teamName || req.body?.name,
        idempotencyKey,
      },
      req.user.id
    );
    return res.status(result.idempotentReplay ? 200 : 201).json({
      success: true,
      team: result.team,
      ...(result.joinCode && { joinCode: result.joinCode }),
      idempotentReplay: result.idempotentReplay,
    });
  } catch (error) {
    return next(error);
  }
};

const joinTeam = async (req, res, next) => {
  try {
    const team = await teamService.joinTeam(
      {
        teamCode: req.body?.teamCode,
        joinCode: req.body?.joinCode,
      },
      req.user.id
    );
    return res.status(200).json({ success: true, team });
  } catch (error) {
    return next(error);
  }
};

const listAvailableAnimals = async (req, res, next) => {
  try {
    const animals = await teamService.listAvailableAnimalsForGame(req.params.gameId);
    return res.status(200).json({ success: true, animals });
  } catch (error) {
    return next(error);
  }
};

const assignAnimal = async (req, res, next) => {
  try {
    const team = await teamService.assignAnimalToTeam(
      req.params.teamId,
      {
        animalId: req.body?.animalId,
        autoAssign: Boolean(req.body?.autoAssign),
      },
      req.user
    );
    return res.status(200).json({ success: true, team });
  } catch (error) {
    return next(error);
  }
};

const completeRegistration = async (req, res, next) => {
  try {
    const team = await teamService.completeTeamRegistration(req.params.teamId, req.user);
    return res.status(200).json({ success: true, team });
  } catch (error) {
    return next(error);
  }
};

const getTeamDetails = async (req, res, next) => {
  try {
    const team = await teamService.getTeamDetails(req.params.teamId, req.user);
    return res.status(200).json({ success: true, team });
  } catch (error) {
    return next(error);
  }
};

const getMyTeams = async (req, res, next) => {
  try {
    const teams = await teamService.getMyTeams(req.user.id);
    return res.status(200).json({ success: true, teams });
  } catch (error) {
    return next(error);
  }
};

const leaveTeam = async (req, res, next) => {
  try {
    const result = await teamService.leaveTeam(req.params.teamId, req.user.id);
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    return next(error);
  }
};

// --- Admin controllers ---

const listGameTeams = async (req, res, next) => {
  try {
    const teams = await teamService.listTeamsForGame(req.params.gameId);
    return res.status(200).json({ success: true, teams });
  } catch (error) {
    return next(error);
  }
};

const adminAssignPlayer = async (req, res, next) => {
  try {
    const team = await teamService.adminAssignPlayerToTeam(
      req.params.gameId,
      req.params.teamId,
      { userId: req.body?.userId, email: req.body?.email },
      req.user.id
    );
    return res.status(200).json({ success: true, team });
  } catch (error) {
    return next(error);
  }
};

const adminRemovePlayer = async (req, res, next) => {
  try {
    const team = await teamService.adminRemovePlayerFromTeam(
      req.params.gameId,
      req.params.teamId,
      req.params.userId,
      req.user.id
    );
    return res.status(200).json({ success: true, team });
  } catch (error) {
    return next(error);
  }
};

const adminAssignAnimal = async (req, res, next) => {
  try {
    const team = await teamService.assignAnimalToTeam(
      req.params.teamId,
      {
        animalId: req.body?.animalId,
        autoAssign: Boolean(req.body?.autoAssign),
        expectedGameId: req.params.gameId,
      },
      req.user
    );
    return res.status(200).json({ success: true, team });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  validateRoom,
  createTeam,
  joinTeam,
  listAvailableAnimals,
  assignAnimal,
  completeRegistration,
  getTeamDetails,
  getMyTeams,
  leaveTeam,
  listGameTeams,
  adminAssignPlayer,
  adminRemovePlayer,
  adminAssignAnimal,
};
