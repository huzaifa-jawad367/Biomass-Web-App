import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { createBiomassReport, getInterpretationProvider, normalizeReportFacts } from "../../../lib/biomassReport.mjs";
import { JsonBodyError, readBoundedJson } from "../../../lib/boundedJson";
import dbConnect from "../../../lib/dbConnect";
import Biomass from "../../../models/Biomass";
import BiomassPrediction from "../../../models/BiomassPrediction";
import { reserveModelInterpretation } from "../../../models/ReportSendQuota";
import { createClient } from "../../../utils/supabase/server";

const failure = (message, status) => NextResponse.json({ message }, { status });

export async function POST(request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.id) return failure("Sign in to generate a report.", 401);

  try {
    const { predictionId, surveyId } = (await readBoundedJson(request, 1024)) ?? {};
    const id = surveyId ?? predictionId;
    if ((surveyId != null && predictionId != null) || typeof id !== "string" || !mongoose.isObjectIdOrHexString(id)) {
      return failure("Select a verified biomass result first.", 400);
    }

    await dbConnect();
    const ownerId = user.id;
    const result = surveyId
      ? await Biomass.findOne({ _id: id, ownerId, verifiedPrediction: true })
        .select("area biomass densityRange reportMetrics").lean()
      : (await BiomassPrediction.findOne({ _id: id, ownerId, expiresAt: { $gt: new Date() } })
        .select("survey.area survey.biomass survey.densityRange survey.reportMetrics").lean())?.survey;
    if (!result) return failure("Verified result unavailable. Recalculate before generating a report.", 404);

    const facts = normalizeReportFacts({
      area: result.area,
      meanDensity: result.biomass,
      range: result.densityRange,
      metrics: result.reportMetrics,
    });
    if (!facts) return failure("This result could not be interpreted. Recalculate before generating a report.", 422);

    const allowProvider = getInterpretationProvider() !== "template" &&
      await reserveModelInterpretation(ownerId).catch(() => false);

    return NextResponse.json(await createBiomassReport(facts, { allowProvider }));
  } catch (error) {
    if (error instanceof JsonBodyError) return failure(error.message, error.status);
    console.error("Could not load the biomass report", { name: error.name });
    return failure("Could not load the report. Try again later.", 503);
  }
}
