const mongoose = require('mongoose');

const locationSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Location name is required'],
      trim: true,
      maxlength: [150, 'Location name cannot exceed 150 characters'],
    },
    latitude: {
      type: Number,
      required: [true, 'Latitude is required'],
      min: [-90, 'Latitude must be between -90 and 90'],
      max: [90, 'Latitude must be between -90 and 90'],
    },
    longitude: {
      type: Number,
      required: [true, 'Longitude is required'],
      min: [-180, 'Longitude must be between -180 and 180'],
      max: [180, 'Longitude must be between -180 and 180'],
    },
    allowedRadiusMeters: {
      type: Number,
      required: [true, 'Allowed radius in metres is required'],
      default: 25,
      min: [1, 'Allowed radius must be at least 1 metre'],
      max: [10000, 'Allowed radius cannot exceed 10000 metres'],
    },
    maximumAccuracyMeters: {
      type: Number,
      default: 30,
      min: [1, 'Maximum accuracy must be at least 1 metre'],
      max: [5000, 'Maximum accuracy cannot exceed 5000 metres'],
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'INACTIVE', 'ARCHIVED'],
      default: 'ACTIVE',
      required: true,
    },
  },
  {
    timestamps: true,
    collection: 'locations',
  }
);

locationSchema.index({ status: 1 });
locationSchema.index({ latitude: 1, longitude: 1 });

module.exports = mongoose.model('Location', locationSchema);
