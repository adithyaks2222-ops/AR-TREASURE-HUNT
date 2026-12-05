const mongoose = require('mongoose');

const teamSchema = new mongoose.Schema(
  {
    teamCode: {
      type: String,
      unique: true,
      sparse: true,
      uppercase: true,
      trim: true,
    },
    joinCodeHash: {
      type: String,
      default: null,
      select: false,
    },
    idempotencyKey: {
      type: String,
      default: null,
      trim: true,
    },
    name: {
      type: String,
      required: [true, 'Team name is required'],
      trim: true,
      maxlength: [100, 'Team name cannot exceed 100 characters'],
    },
    game: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Game',
      required: [true, 'Game reference is required'],
    },
    leader: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    status: {
      type: String,
      enum: ['WAITING', 'ACTIVE', 'COMPLETED', 'DISQUALIFIED'],
      default: 'WAITING',
      required: true,
    },
    registrationStatus: {
      type: String,
      enum: ['DRAFT', 'REGISTERED'],
      default: 'DRAFT',
      required: true,
    },
    registeredAt: {
      type: Date,
      default: null,
    },
    assignedAnimal: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Animal',
      default: null,
    },
    assignedRoute: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Route',
      default: null,
    },
    currentQuestion: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Question',
      default: null,
    },
    completedQuestions: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Question',
      },
    ],
    questionCompletions: [
      {
        question: {
          type: mongoose.Schema.Types.ObjectId,
          ref: 'Question',
          required: true,
        },
        answeredBy: {
          type: mongoose.Schema.Types.ObjectId,
          ref: 'User',
          required: true,
        },
        completedAt: {
          type: Date,
          required: true,
        },
      },
    ],
    completedAt: {
      type: Date,
      default: null,
    },
    progress: {
      score: {
        type: Number,
        default: 0,
        min: [0, 'Score cannot be negative'],
      },
      completedCount: {
        type: Number,
        default: 0,
        min: [0, 'Completed count cannot be negative'],
      },
      totalQuestions: {
        type: Number,
        default: 0,
        min: [0, 'Total questions cannot be negative'],
      },
      lastActivityAt: {
        type: Date,
        default: null,
      },
    },
  },
  {
    timestamps: true,
    collection: 'teams',
  }
);

teamSchema.index({ game: 1, name: 1 }, { unique: true });
teamSchema.index({ game: 1, status: 1 });
teamSchema.index(
  { game: 1, assignedAnimal: 1 },
  {
    unique: true,
    partialFilterExpression: { assignedAnimal: { $type: 'objectId' } },
  }
);
teamSchema.index(
  { game: 1, assignedRoute: 1 },
  {
    unique: true,
    partialFilterExpression: { assignedRoute: { $type: 'objectId' } },
  }
);
teamSchema.index(
  { game: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  }
);

module.exports = mongoose.model('Team', teamSchema);
