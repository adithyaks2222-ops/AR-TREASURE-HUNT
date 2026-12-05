const mongoose = require('mongoose');

const routeAllocationSchema = new mongoose.Schema(
  {
    allocationId: {
      type: String,
      required: [true, 'Allocation identifier is required'],
      unique: true,
      uppercase: true,
      trim: true,
    },
    game: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Game',
      required: [true, 'Game reference is required'],
    },
    routes: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Route',
        required: true,
      },
    ],
    status: {
      type: String,
      enum: ['DRAFT', 'APPROVED', 'LOCKED'],
      default: 'DRAFT',
      required: true,
    },
    numberOfRoutes: {
      type: Number,
      required: true,
      min: [1, 'numberOfRoutes must be at least 1'],
    },
    questionsPerRoute: {
      type: Number,
      required: true,
      min: [1, 'questionsPerRoute must be at least 1'],
    },
    totalAllocatedQuestions: {
      type: Number,
      required: true,
      min: [1, 'totalAllocatedQuestions must be at least 1'],
    },
    seed: {
      type: String,
      required: true,
    },
    validationReport: {
      isValid: { type: Boolean, default: true },
      duplicateQuestionsDetected: { type: Boolean, default: false },
      missingProgressionReferences: [{ type: String }],
      errors: [{ type: String }],
    },
    generatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    approvedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    collection: 'route_allocations',
  }
);

routeAllocationSchema.index({ game: 1, status: 1 });
routeAllocationSchema.index(
  { game: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: ['APPROVED', 'LOCKED'] } },
  }
);

module.exports = mongoose.model('RouteAllocation', routeAllocationSchema);
