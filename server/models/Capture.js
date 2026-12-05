const mongoose = require('mongoose');

const captureSchema = new mongoose.Schema(
  {
    game: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Game',
      required: [true, 'Game reference is required'],
    },
    team: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Team',
      required: [true, 'Team reference is required'],
    },
    player: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Player reference is required'],
    },
    question: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Question',
      required: [true, 'Question reference is required'],
    },
    animal: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Animal',
      required: [true, 'Animal reference is required'],
    },
    marker: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Marker',
      required: [true, 'Marker reference is required'],
    },
    encounter: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Encounter',
      default: null,
    },
    idempotencyKey: {
      type: String,
      default: null,
      trim: true,
    },
    capturedAt: {
      type: Date,
      default: Date.now,
      immutable: true,
    },
    validationStatus: {
      type: String,
      enum: ['PENDING', 'VALIDATED', 'REJECTED'],
      default: 'VALIDATED',
      required: true,
    },
  },
  {
    timestamps: true,
    collection: 'captures',
  }
);

captureSchema.pre('validate', function () {
  if (this.isNew) {
    this.capturedAt = new Date();
  }
});

captureSchema.index({ game: 1, team: 1, question: 1 }, { unique: true });
captureSchema.index(
  { game: 1, team: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  }
);
captureSchema.index({ game: 1, player: 1 });
captureSchema.index({ game: 1, validationStatus: 1 });
captureSchema.index({ game: 1, validationStatus: 1, capturedAt: -1 });

module.exports = mongoose.model('Capture', captureSchema);
