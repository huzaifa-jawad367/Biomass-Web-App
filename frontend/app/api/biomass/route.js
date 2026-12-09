import mongoose from "mongoose";
import { NextResponse } from "next/server";
import dbConnect from "../../../lib/dbConnect";
import { JsonBodyError, readBoundedJson } from "../../../lib/boundedJson";
import Biomass from "../../../models/Biomass";
import BiomassPrediction from "../../../models/BiomassPrediction";
import { createClient } from "../../../utils/supabase/server";

async function signedInOwnerId() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return user?.id;
}

function unauthorized() {
  return NextResponse.json({ message: "Sign in to access your surveys." }, { status: 401 });
}

export async function POST(request) {
  try {
    const ownerId = await signedInOwnerId();
    if (!ownerId) return unauthorized();

    const { predictionId } = (await readBoundedJson(request, 1024)) ?? {};
    if (typeof predictionId !== "string" || !mongoose.isObjectIdOrHexString(predictionId)) {
      return NextResponse.json({ message: "Calculate a biomass result before saving." }, { status: 400 });
    }

    await dbConnect();
    const saved = await Biomass.findOne({ _id: predictionId, ownerId }).lean();
    if (saved) return NextResponse.json({ data: saved });

    const prediction = await BiomassPrediction.findOne({
      _id: predictionId, ownerId, expiresAt: { $gt: new Date() },
    }).lean();
    if (!prediction) {
      return NextResponse.json({ message: "Prediction unavailable. Recalculate before saving." }, { status: 404 });
    }

    const survey = await Biomass.findOneAndUpdate(
      { _id: predictionId, ownerId },
      { $setOnInsert: { ...prediction.survey, ownerId, verifiedPrediction: true } },
      { upsert: true, new: true, runValidators: true },
    );
    return NextResponse.json({ data: survey }, { status: 201 });
  } catch (error) {
    if (error instanceof JsonBodyError) return NextResponse.json({ message: error.message }, { status: error.status });
    if (error.code === 11000) {
      return NextResponse.json({ message: "A save already completed. Refresh your surveys." }, { status: 409 });
    }
    console.error("Error saving biomass data:", error);
    return NextResponse.json({ message: "Could not save the survey." }, { status: 500 });
  }
}

export async function GET(request) {
  try {
    const ownerId = await signedInOwnerId();
    if (!ownerId) return unauthorized();

    const id = request.nextUrl.searchParams.get("id");
    if (id && !mongoose.isObjectIdOrHexString(id)) {
      return NextResponse.json({ message: "Invalid survey ID." }, { status: 400 });
    }

    await dbConnect();
    if (id) {
      const survey = await Biomass.findOne({ _id: id, ownerId }).select("-userEmail").lean();
      if (!survey) return NextResponse.json({ message: "Survey not found." }, { status: 404 });
      return NextResponse.json({ data: survey });
    }
    const surveys = Biomass.find({ ownerId }).sort({ createdAt: -1 }).lean();
    if (request.nextUrl.searchParams.get("view") === "regions") surveys.select("coordinates createdAt");
    else surveys.select("-userEmail");
    return NextResponse.json({ data: await surveys });
  } catch (error) {
    console.error("Error fetching biomass data:", error);
    return NextResponse.json({ message: "Could not load surveys." }, { status: 500 });
  }
}

export async function DELETE(request) {
  try {
    const ownerId = await signedInOwnerId();
    if (!ownerId) return unauthorized();

    const { id } = await request.json();
    if (!mongoose.isObjectIdOrHexString(id)) {
      return NextResponse.json({ message: "Invalid survey ID." }, { status: 400 });
    }
    await dbConnect();
    const survey = await Biomass.findOneAndDelete({ _id: id, ownerId });
    if (!survey) return NextResponse.json({ message: "Survey not found." }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error deleting survey:", error);
    return NextResponse.json({ message: "Could not delete the survey." }, { status: 500 });
  }
}
