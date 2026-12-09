import mongoose from "mongoose";

const quotaSchema = new mongoose.Schema({
  _id: String,
  count: Number,
  expiresAt: { type: Date, required: true, expires: 0 },
});

const ReportSendQuota = mongoose.models.ReportSendQuota || mongoose.model("ReportSendQuota", quotaSchema);
const DAY_MS = 24 * 60 * 60 * 1000;

async function takeSlot(scope, limit, day) {
  const filter = { _id: `${day}:${scope}`, count: { $lt: limit } };
  const update = { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((day + 2) * DAY_MS) } };
  try {
    return Boolean(await ReportSendQuota.findOneAndUpdate(filter, update, { upsert: true, new: true }));
  } catch (error) {
    if (error.code !== 11000) throw error;
    // Another request either inserted the bucket or brought it to the limit.
    return Boolean(await ReportSendQuota.findOneAndUpdate(filter, update, { new: true }));
  }
}

export async function reserveReportSend(userId) {
  const day = Math.floor(Date.now() / DAY_MS);
  return await takeSlot(`user:${userId}`, 5, day) && await takeSlot("global", 50, day);
}

export async function reserveModelInterpretation(userId) {
  const day = Math.floor(Date.now() / DAY_MS);
  return await takeSlot(`model:user:${userId}`, 10, day) && await takeSlot("model:global", 100, day);
}
