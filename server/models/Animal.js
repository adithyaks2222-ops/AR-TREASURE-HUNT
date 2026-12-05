const mongoose = require('mongoose');

const animalSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      unique: true,
      sparse: true,
      uppercase: true,
      trim: true,
    },
    name: {
      type: String,
      required: [true, 'Animal name is required'],
      trim: true,
      maxlength: [100, 'Animal name cannot exceed 100 characters'],
    },
    description: {
      type: String,
      trim: true,
      default: '',
      maxlength: [1000, 'Description cannot exceed 1000 characters'],
    },
    modelAssetPath: {
      type: String,
      required: [true, '3D model asset path is required'],
      trim: true,
    },
    previewImagePath: {
      type: String,
      required: [true, 'Preview image path is required'],
      trim: true,
    },
    status: {
      type: String,
      enum: ['AVAILABLE', 'UNAVAILABLE', 'ARCHIVED'],
      default: 'AVAILABLE',
      required: true,
    },
  },
  {
    timestamps: true,
    collection: 'animals',
  }
);

animalSchema.index({ name: 1, status: 1 });

module.exports = mongoose.model('Animal', animalSchema);
