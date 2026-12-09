import mongoose from "mongoose";

const predictionSchema = new mongoose.Schema({
  ownerId: { type: String, required: true },
  survey: { type: mongoose.Schema.Types.Mixed, required: true },
  expiresAt: { type: Date, required: true, expires: 0 },
});

export default mongoose.models.BiomassPrediction || mongoose.model("BiomassPrediction", predictionSchema);
