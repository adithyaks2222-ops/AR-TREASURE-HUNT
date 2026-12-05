const mongoose = require('mongoose');

const questionSchema = new mongoose.Schema(
  {
    questionId: {
      type: String,
      uppercase: true,
      trim: true,
    },
    title: {
      type: String,
      trim: true,
      default: '',
      maxlength: [150, 'Question title cannot exceed 150 characters'],
    },
    game: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Game',
      required: [true, 'Game reference is required'],
    },
    questionText: {
      type: String,
      required: [true, 'Question text is required'],
      trim: true,
      maxlength: [2000, 'Question text cannot exceed 2000 characters'],
    },
    answerHash: {
      type: String,
      required: [true, 'Answer hash is required'],
      select: false,
    },
    difficulty: {
      type: String,
      enum: ['EASY', 'MEDIUM', 'HARD'],
      default: 'MEDIUM',
      required: true,
    },
    location: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Location',
      required: [true, 'Location reference is required'],
    },
    marker: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Marker',
      required: [true, 'Marker reference is required'],
    },
    nextQuestion: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Question',
      default: null,
    },
    orderIndex: {
      type: Number,
      default: null,
      min: [0, 'Order index cannot be negative'],
    },
    status: {
      type: String,
      enum: ['DRAFT', 'ACTIVE', 'INACTIVE', 'ARCHIVED'],
      default: 'ACTIVE',
      required: true,
    },
  },
  {
    timestamps: true,
    collection: 'questions',
  }
);

questionSchema.index({ game: 1, status: 1 });
questionSchema.index({ game: 1, marker: 1 }, { unique: true });
questionSchema.index({ game: 1, location: 1 });
questionSchema.index(
  { game: 1, questionId: 1 },
  {
    unique: true,
    partialFilterExpression: { questionId: { $type: 'string' } },
  }
);

module.exports = mongoose.model('Question', questionSchema);
