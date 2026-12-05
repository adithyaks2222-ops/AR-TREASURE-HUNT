const allocationService = require('../services/allocationService');

const generateAllocation = async (req, res, next) => {
  try {
    const allocation = await allocationService.generateDraftAllocation(
      req.params.gameId,
      req.user.id,
      {
        seed: req.body?.seed,
      }
    );
    return res.status(201).json({ success: true, allocation });
  } catch (error) {
    return next(error);
  }
};

const listAllocations = async (req, res, next) => {
  try {
    const allocations = await allocationService.listAllocations(req.params.gameId);
    return res.status(200).json({ success: true, allocations });
  } catch (error) {
    return next(error);
  }
};

const getAllocationById = async (req, res, next) => {
  try {
    const allocation = await allocationService.getAllocationById(
      req.params.gameId,
      req.params.allocationId
    );
    return res.status(200).json({ success: true, allocation });
  } catch (error) {
    return next(error);
  }
};

const approveAllocation = async (req, res, next) => {
  try {
    const allocation = await allocationService.approveAllocation(
      req.params.gameId,
      req.params.allocationId,
      req.user.id
    );
    return res.status(200).json({ success: true, allocation });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  generateAllocation,
  listAllocations,
  getAllocationById,
  approveAllocation,
};
