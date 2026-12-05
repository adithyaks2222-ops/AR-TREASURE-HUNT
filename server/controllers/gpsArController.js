const arCaptureService = require('../services/arCaptureService');

const validateGps = async (req, res, next) => {
  try {
    const result = await arCaptureService.validateGpsLocation(
      req.params.gameId,
      {
        latitude: req.body?.latitude,
        longitude: req.body?.longitude,
        accuracy: req.body?.accuracy,
        timestamp: req.body?.timestamp,
        questionId: req.body?.questionId,
      },
      req.user.id
    );
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    return next(error);
  }
};

const recognizeMarker = async (req, res, next) => {
  try {
    const result = await arCaptureService.recognizeMarker(
      req.params.gameId,
      {
        markerAuthToken: req.body?.markerAuthToken,
        markerIdentifier: req.body?.markerIdentifier,
        encounterId: req.body?.encounterId,
      },
      req.user.id
    );
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    return next(error);
  }
};

const getEncounter = async (req, res, next) => {
  try {
    const encounter = await arCaptureService.getEncounter(
      req.params.gameId,
      req.params.encounterId,
      req.user.id
    );
    return res.status(200).json({ success: true, encounter });
  } catch (error) {
    return next(error);
  }
};

const captureAnimal = async (req, res, next) => {
  try {
    const result = await arCaptureService.captureAnimal(
      req.params.gameId,
      {
        encounterId: req.body?.encounterId,
        captureRequestId: req.body?.captureRequestId,
      },
      req.user.id
    );
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  validateGps,
  recognizeMarker,
  getEncounter,
  captureAnimal,
};
