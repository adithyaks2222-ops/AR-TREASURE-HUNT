const mongoose = require('mongoose');

const teamAssignmentSchema = new mongoose.Schema(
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
    route: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Route',
      required: [true, 'Route reference is required'],
    },
    animal: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Animal',
      required: [true, 'Animal reference is required'],
    },
    status: {
      type: String,
      enum: ['ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'REVOKED'],
      default: 'ASSIGNED',
      required: true,
    },
  },
  {
    timestamps: true,
    collection: 'team_assignments',
  }
);

teamAssignmentSchema.post('save', async function (doc) {
  if (doc.status !== 'REVOKED') {
    await mongoose
      .model('Team')
      .updateOne({ _id: doc.team, game: doc.game }, { $set: { assignedAnimal: doc.animal } });
  }
});

teamAssignmentSchema.index({ game: 1, team: 1 }, { unique: true });
teamAssignmentSchema.index({ game: 1, animal: 1 }, { unique: true });
teamAssignmentSchema.index({ game: 1, route: 1 }, { unique: true });
teamAssignmentSchema.index({ game: 1, status: 1 });

module.exports = mongoose.model('TeamAssignment', teamAssignmentSchema);
