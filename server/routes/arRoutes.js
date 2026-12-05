const express = require('express');
const gpsArController = require('../controllers/gpsArController');
const { protect } = require('../middleware/authMiddleware');
const { verifyCsrf } = require('../middleware/csrfMiddleware');
const { createRateLimiter } = require('../middleware/rateLimitMiddleware');

const router = express.Router();

const arLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 30,
  keyByUser: true,
  message: 'Too many marker recognition requests. Please wait a moment.',
});

router.use(protect, verifyCsrf);

router.post('/:gameId/recognize', arLimiter, gpsArController.recognizeMarker);
router.get('/:gameId/encounter/:encounterId', gpsArController.getEncounter);

module.exports = router;
