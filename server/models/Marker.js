const mongoose = require('mongoose');

const markerSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Marker name is required'],
      trim: true,
      maxlength: [150, 'Marker name cannot exceed 150 characters'],
    },
    identifier: {
      type: String,
      required: [true, 'Marker identifier is required'],
      unique: true,
      trim: true,
      maxlength: [100, 'Marker identifier cannot exceed 100 characters'],
    },
    referenceImagePath: {
      type: String,
      required: [true, 'Reference image path is required'],
      trim: true,
    },
    mindTargetPath: {
      type: String,
      required: [true, 'MindAR target file reference is required'],
      trim: true,
    },
    location: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Location',
      required: [true, 'Location reference is required'],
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
    collection: 'markers',
  }
);

markerSchema.index({ location: 1, status: 1 });

module.exports = mongoose.model('Marker', markerSchema);
