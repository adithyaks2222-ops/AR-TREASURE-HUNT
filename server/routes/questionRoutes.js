const express = require('express');
const questionController = require('../controllers/questionController');

const router = express.Router({ mergeParams: true });

router.get('/references', questionController.listReferenceOptions);
router.post('/', questionController.createQuestion);
router.get('/', questionController.listQuestions);
router.get('/:questionId', questionController.getQuestionById);
router.put('/:questionId', questionController.updateQuestion);
router.patch('/:questionId/status', questionController.updateQuestionStatus);

module.exports = router;
