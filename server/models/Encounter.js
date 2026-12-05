const mongoose = require('mongoose');

const ENCOUNTER_STATUSES = [
  'GPS_VALIDATED',
  'MARKER_VALIDATED',
  'CAPTURED',
  'EXPIRED',
  'REJECTED',
];

const encounterSchema = new mongoose.Schema(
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
    question: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Question',
      required: [true, 'Question reference is required'],
    },
    marker: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Marker',
      required: [true, 'Marker reference is required'],
    },
    location: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Location',
      required: [true, 'Location reference is required'],
    },
    assignedAnimal: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Animal',
      required: [true, 'Assigned animal reference is required'],
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Creator reference is required'],
    },
    status: {
      type: String,
      enum: ENCOUNTER_STATUSES,
      default: 'GPS_VALIDATED',
      required: true,
    },
    isOpen: {
      type: Boolean,
      default: true,
      required: true,
    },
    markerAuthTokenHash: {
      type: String,
      default: null,
      select: false,
    },
    markerAuthTokenUsedAt: {
      type: Date,
      default: null,
    },
    gpsTelemetry: {
      latitude: { type: Number, required: true },
      longitude: { type: Number, required: true },
      accuracy: { type: Number, required: true },
      distanceMeters: { type: Number, required: true },
      submittedAt: { type: Date, required: true },
    },
    gpsValidatedAt: {
      type: Date,
      required: true,
    },
    markerValidatedAt: {
      type: Date,
      default: null,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    capturedAt: {
      type: Date,
      default: null,
    },
    captureRequestId: {
      type: String,
      default: null,
      trim: true,
    },
  },
  {
    timestamps: true,
    collection: 'encounters',
  }
);

encounterSchema.index(
  { game: 1, team: 1, question: 1 },
  {
    unique: true,
    partialFilterExpression: { isOpen: true },
  }
);
encounterSchema.index({ game: 1, team: 1, question: 1, status: 1 });
encounterSchema.index({ expiresAt: 1 });
encounterSchema.index(
  { game: 1, team: 1, captureRequestId: 1 },
  {
    unique: true,
    partialFilterExpression: { captureRequestId: { $type: 'string' } },
  }
);

module.exports = mongoose.model('Encounter', encounterSchema);
