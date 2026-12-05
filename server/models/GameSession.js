const mongoose = require('mongoose');

const gameSessionSchema = new mongoose.Schema(
  {
    game: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Game',
      required: [true, 'Game reference is required'],
    },
    status: {
      type: String,
      enum: ['INITIALIZING', 'ACTIVE', 'PAUSED', 'ENDED', 'ABORTED'],
      default: 'INITIALIZING',
      required: true,
    },
    startedAt: {
      type: Date,
      default: Date.now,
      immutable: true,
    },
    endedAt: {
      type: Date,
      default: null,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
    collection: 'game_sessions',
  }
);

gameSessionSchema.pre('validate', function () {
  if (this.isNew) {
    this.startedAt = new Date();
  }
});

gameSessionSchema.index({ game: 1, status: 1 });
gameSessionSchema.index({ game: 1, startedAt: -1 });
gameSessionSchema.index(
  { game: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'ACTIVE' },
  }
);

module.exports = mongoose.model('GameSession', gameSessionSchema);
