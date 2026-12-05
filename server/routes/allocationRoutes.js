const express = require('express');
const allocationController = require('../controllers/allocationController');

const router = express.Router({ mergeParams: true });

router.post('/generate', allocationController.generateAllocation);
router.get('/', allocationController.listAllocations);
router.get('/:allocationId', allocationController.getAllocationById);
router.post('/:allocationId/approve', allocationController.approveAllocation);

module.exports = router;
