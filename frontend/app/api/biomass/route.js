import mongoose from "mongoose";
import { NextResponse } from "next/server";
import dbConnect from "../../../lib/dbConnect";
import Biomass from "../../../models/Biomass";
import { createClient } from "../../../utils/supabase/server";
import { normalizeReportMetrics } from "../../../lib/biomassReport.mjs";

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

    const { coordinates, imageUrl, biomass, rasterBounds, densityRange, area, reportMetrics } = await request.json();
    const validCoordinates = Array.isArray(coordinates) && coordinates.length >= 3 &&
      coordinates.every(coord => Number.isFinite(coord?.lat) && Math.abs(coord.lat) <= 90 &&
        Number.isFinite(coord?.lng) && Math.abs(coord.lng) <= 180);
    const validBounds = rasterBounds == null || (
      ["north", "south", "east", "west"].every(key => Number.isFinite(rasterBounds[key])) &&
      rasterBounds.north > rasterBounds.south && rasterBounds.east > rasterBounds.west &&
      Math.abs(rasterBounds.north) <= 90 && Math.abs(rasterBounds.south) <= 90 &&
      Math.abs(rasterBounds.east) <= 180 && Math.abs(rasterBounds.west) <= 180
    );
    const validRange = densityRange == null || (
      Number.isFinite(densityRange.min) && Number.isFinite(densityRange.max) && densityRange.min <= densityRange.max
    );
    const metrics = normalizeReportMetrics(reportMetrics, densityRange);
    if (!validCoordinates || !validBounds || !validRange || (reportMetrics != null && !metrics) ||
        !Number.isFinite(biomass) || typeof imageUrl !== "string" || !imageUrl) {
      return NextResponse.json({ message: "Invalid survey result." }, { status: 400 });
    }

    await dbConnect();
    const survey = await Biomass.create({
      coordinates, imageUrl, biomass, ownerId, rasterBounds, densityRange, area,
      reportMetrics: metrics ?? undefined,
    });
    return NextResponse.json({ data: survey }, { status: 201 });
  } catch (error) {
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
