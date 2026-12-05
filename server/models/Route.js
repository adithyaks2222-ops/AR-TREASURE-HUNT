const mongoose = require('mongoose');

const routeSchema = new mongoose.Schema(
  {
    game: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Game',
      required: [true, 'Game reference is required'],
    },
    allocation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'RouteAllocation',
      default: null,
    },
    routeNumber: {
      type: Number,
      default: null,
      min: [1, 'Route number must be at least 1'],
    },
    name: {
      type: String,
      trim: true,
      default: '',
      maxlength: [150, 'Route name cannot exceed 150 characters'],
    },
    questions: {
      type: [
        {
          type: mongoose.Schema.Types.ObjectId,
          ref: 'Question',
          required: true,
        },
      ],
      validate: [
        {
          validator: function (arr) {
            const ids = arr.map((id) => id.toString());
            return new Set(ids).size === ids.length;
          },
          message: 'Route cannot contain duplicate questions',
        },
        {
          validator: function (arr) {
            if (this.status === 'DRAFT') {
              return true;
            }
            return arr.length > 0;
          },
          message: 'Non-draft route must contain at least one question',
        },
      ],
    },
    status: {
      type: String,
      enum: ['DRAFT', 'ACTIVE', 'COMPLETED', 'ARCHIVED'],
      default: 'ACTIVE',
      required: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Creator reference is required'],
    },
  },
  {
    timestamps: true,
    collection: 'routes',
  }
);

routeSchema.index({ game: 1, status: 1 });
routeSchema.index({ game: 1, questions: 1 }, { unique: true });
routeSchema.index({ allocation: 1, routeNumber: 1 });
routeSchema.index({ createdBy: 1 });

module.exports = mongoose.model('Route', routeSchema);
