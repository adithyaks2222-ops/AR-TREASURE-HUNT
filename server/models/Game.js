const mongoose = require('mongoose');

const GAME_STATUSES = [
  'DRAFT',
  'REGISTRATION',
  'READY',
  'ACTIVE',
  'PAUSED',
  'COMPLETED',
  'CANCELLED',
];

const gameSchema = new mongoose.Schema(
  {
    gameId: {
      type: String,
      unique: true,
      sparse: true,
      uppercase: true,
      trim: true,
    },
    name: {
      type: String,
      required: [true, 'Game name is required'],
      trim: true,
      maxlength: [150, 'Game name cannot exceed 150 characters'],
    },
    description: {
      type: String,
      trim: true,
      default: '',
      maxlength: [2000, 'Description cannot exceed 2000 characters'],
    },
    roomCode: {
      type: String,
      required: [true, 'Room code is required'],
      unique: true,
      uppercase: true,
      trim: true,
      minlength: [4, 'Room code must be at least 4 characters'],
      maxlength: [16, 'Room code cannot exceed 16 characters'],
    },
    status: {
      type: String,
      enum: GAME_STATUSES,
      default: 'DRAFT',
      required: true,
    },
    gameDate: {
      type: Date,
      default: null,
    },
    startTime: {
      type: String,
      trim: true,
      default: null,
    },
    registrationDeadline: {
      type: Date,
      default: null,
    },
    configuration: {
      maxTeams: {
        type: Number,
        default: 10,
        min: [1, 'maxTeams must be at least 1'],
      },
      maxTeamSize: {
        type: Number,
        default: 5,
        min: [1, 'maxTeamSize must be at least 1'],
      },
      questionsPerTeam: {
        type: Number,
        default: 5,
        min: [1, 'questionsPerTeam must be at least 1'],
      },
      defaultRadiusMeters: {
        type: Number,
        default: 25,
        min: [1, 'defaultRadiusMeters must be at least 1'],
      },
      allowHints: {
        type: Boolean,
        default: true,
      },
      timeLimitMinutes: {
        type: Number,
        default: 60,
        min: [1, 'timeLimitMinutes must be at least 1'],
      },
      requireArCapture: {
        type: Boolean,
        default: true,
      },
    },
    admin: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Administrator reference is required'],
    },
    startedAt: {
      type: Date,
      default: null,
    },
    pausedAt: {
      type: Date,
      default: null,
    },
    resumedAt: {
      type: Date,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
    endedAt: {
      type: Date,
      default: null,
    },
    activitySequence: {
      type: Number,
      default: 0,
      min: [0, 'Activity sequence cannot be negative'],
    },
    allocationLock: {
      token: { type: String, default: null },
      operation: { type: String, default: null },
      expiresAt: { type: Date, default: null },
      fenceVersion: { type: Number, default: 0 },
    },
  },
  {
    timestamps: true,
    collection: 'games',
  }
);

gameSchema.index({ admin: 1, status: 1 });
gameSchema.index({ status: 1 });

module.exports = mongoose.model('Game', gameSchema);
