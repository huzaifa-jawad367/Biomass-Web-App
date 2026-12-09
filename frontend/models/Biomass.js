import mongoose from 'mongoose';

const biomassSchema = new mongoose.Schema({
  coordinates: {
    type: [{
      lat: Number,
      lng: Number
    }],
    required: true,
  },
  imageUrl: {
    type: String,
    required: true,
  },
  nativeRasterUrl: String,
  biomass: {
    type: Number,
    required: true,
  },
  ownerId: {
    type: String,
    required: true,
  },
  verifiedPrediction: Boolean,
  rasterBounds: { north: Number, south: Number, east: Number, west: Number },
  densityRange: { min: Number, max: Number },
  reportMetrics: {
    imageryYear: Number,
    medianDensity: Number,
    validPixels: Number,
    parcelPixels: Number,
  },
  area: Number,
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

// Create index for faster queries
biomassSchema.index({ ownerId: 1, createdAt: -1 });

const Biomass = mongoose.models.Biomass || mongoose.model('Biomass', biomassSchema);

export default Biomass;
