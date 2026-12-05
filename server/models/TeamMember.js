const mongoose = require('mongoose');

const teamMemberSchema = new mongoose.Schema(
  {
    team: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Team',
      required: [true, 'Team reference is required'],
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User reference is required'],
    },
    game: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Game',
      required: [true, 'Game reference is required'],
    },
    role: {
      type: String,
      enum: ['LEADER', 'MEMBER'],
      default: 'MEMBER',
      required: true,
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'LEFT', 'REMOVED'],
      default: 'ACTIVE',
      required: true,
    },
    joinedAt: {
      type: Date,
      default: Date.now,
      immutable: true,
    },
  },
  {
    timestamps: true,
    collection: 'team_members',
  }
);

teamMemberSchema.pre('validate', function () {
  if (this.isNew) {
    this.joinedAt = new Date();
  }
});

teamMemberSchema.index({ team: 1, user: 1 }, { unique: true });
teamMemberSchema.index(
  { game: 1, user: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'ACTIVE' },
  }
);
teamMemberSchema.index({ team: 1, status: 1 });

module.exports = mongoose.model('TeamMember', teamMemberSchema);
