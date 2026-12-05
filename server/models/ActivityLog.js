const mongoose = require('mongoose');

const ACTIVITY_EVENT_TYPES = [
  'GAME_CREATED',
  'GAME_UPDATED',
  'GAME_STARTED',
  'GAME_PAUSED',
  'GAME_RESUMED',
  'GAME_COMPLETED',
  'GAME_CANCELLED',
  'QUESTION_CREATED',
  'QUESTION_UPDATED',
  'QUESTION_ACTIVATED',
  'QUESTION_DEACTIVATED',
  'ROUTE_ALLOCATION_GENERATED',
  'ROUTE_ALLOCATION_REGENERATED',
  'ROUTE_ALLOCATION_APPROVED',
  'PLAYER_JOINED',
  'PLAYER_LEFT',
  'TEAM_CREATED',
  'TEAM_LEADER_TRANSFERRED',
  'TEAM_REGISTERED',
  'ANIMAL_ASSIGNED',
  'ROUTE_ASSIGNED',
  'CLUE_UNLOCKED',
  'LOCATION_VALIDATED',
  'MARKER_RECOGNIZED',
  'ANIMAL_ENCOUNTERED',
  'ANIMAL_CAPTURED',
  'CLUE_COMPLETED',
  'FINAL_TREASURE_COMPLETED',
];

const activityLogSchema = new mongoose.Schema(
  {
    game: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Game',
      required: [true, 'Game reference is required'],
      immutable: true,
    },
    team: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Team',
      default: null,
      immutable: true,
    },
    player: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      immutable: true,
    },
    eventType: {
      type: String,
      required: [true, 'Event type is required'],
      enum: ACTIVITY_EVENT_TYPES,
      immutable: true,
    },
    details: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
      immutable: true,
    },
    timestamp: {
      type: Date,
      default: Date.now,
      immutable: true,
    },
    sequenceNumber: {
      type: Number,
      required: [true, 'Sequence number is required'],
      min: [1, 'Sequence number must be at least 1'],
      immutable: true,
    },
  },
  {
    timestamps: false,
    collection: 'activity_logs',
  }
);

activityLogSchema.pre('validate', function () {
  if (this.isNew) {
    this.timestamp = new Date();
  }
});

activityLogSchema.pre('save', function () {
  if (!this.isNew) {
    throw new Error('ActivityLog is append-only and existing documents cannot be modified');
  }
});

const rejectMutation = function () {
  throw new Error('ActivityLog is append-only and cannot be modified or deleted');
};

activityLogSchema.pre('updateOne', rejectMutation);
activityLogSchema.pre('updateMany', rejectMutation);
activityLogSchema.pre('findOneAndUpdate', rejectMutation);
activityLogSchema.pre('replaceOne', rejectMutation);
activityLogSchema.pre('deleteOne', rejectMutation);
activityLogSchema.pre('deleteMany', rejectMutation);
activityLogSchema.pre('findOneAndDelete', rejectMutation);

/**
 * Atomically allocate the next per-game sequenceNumber on Game and append an ActivityLog entry.
 */
activityLogSchema.statics.appendLog = async function ({
  game,
  team = null,
  player = null,
  eventType,
  details = {},
}) {
  const Game = mongoose.model('Game');
  const updatedGame = await Game.findByIdAndUpdate(
    game,
    { $inc: { activitySequence: 1 } },
    { returnDocument: 'after', select: 'activitySequence' }
  );

  if (!updatedGame) {
    throw new Error(`Cannot append ActivityLog: Game ${game} not found`);
  }

  return this.create({
    game,
    team,
    player,
    eventType,
    details,
    sequenceNumber: updatedGame.activitySequence,
  });
};

activityLogSchema.index({ game: 1, sequenceNumber: 1 }, { unique: true });
activityLogSchema.index({ game: 1, eventType: 1, timestamp: -1 });
activityLogSchema.index({ game: 1, team: 1, sequenceNumber: 1 });

module.exports = mongoose.model('ActivityLog', activityLogSchema);
