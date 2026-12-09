import { NextResponse } from "next/server";
import dbConnect from "../../../lib/dbConnect";
import { JsonBodyError, readBoundedJson } from "../../../lib/boundedJson";
import BiomassPrediction from "../../../models/BiomassPrediction";
import { createClient } from "../../../utils/supabase/server";

export const maxDuration = 300;

const failure = (message, status, headers) => NextResponse.json({ message }, { status, headers });

export async function POST(request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.id) return failure("Sign in to calculate biomass.", 401);

  const token = process.env.BIOMASS_API_TOKEN;
  if (!token || token.length < 32) return failure("The prediction service is not configured.", 503);

  let url;
  try {
    url = new URL("/predict", process.env.BIOMASS_API_URL || "http://127.0.0.1:8000");
    const local = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
      return failure("The prediction service requires HTTPS.", 503);
    }
  } catch {
    return failure("The prediction service is not configured.", 503);
  }

  let coordinates;
  try {
    ({ coordinates } = (await readBoundedJson(request, 16_384)) ?? {});
  } catch (error) {
    if (error instanceof JsonBodyError) return failure(error.message, error.status);
    throw error;
  }
  if (!Array.isArray(coordinates) || coordinates.length < 3 || coordinates.length > 128 ||
      !coordinates.every(point => Number.isFinite(point?.lng) && Number.isFinite(point?.lat))) {
    return failure("Select a polygon with 3 to 128 valid vertices.", 422);
  }
  const ring = coordinates.map(({ lng, lat }) => [lng, lat]);

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, "X-Biomass-User-Id": user.id },
      body: JSON.stringify({ coordinates: [[...ring, ring[0]]] }),
      redirect: "error",
      signal: AbortSignal.timeout(270_000),
    });
    const result = await readBoundedJson(response, 2 * 1024 * 1024);
    if (!response.ok) {
      if (response.status === 429) return failure("Prediction capacity is busy. Try again shortly.", 429, { "Retry-After": "60" });
      if (response.status === 422) return failure(result.detail || "Select a valid parcel.", 422);
      return failure("The prediction service could not calculate biomass.", 502);
    }
    if (!result.raster_bounds || typeof result.raster_map !== "string" ||
        !Number.isFinite(result.biomass) || !Number.isFinite(result.area_km2)) {
      return failure("The prediction service returned an incomplete result.", 502);
    }
    const survey = {
      coordinates: ring.map(([lng, lat]) => ({ lat, lng })),
      area: result.area_km2,
      biomass: result.biomass,
      imageUrl: `data:image/png;base64,${result.raster_map}`,
      nativeRasterUrl: typeof result.native_raster === "string" && result.native_raster
        ? `data:image/png;base64,${result.native_raster}` : undefined,
      rasterBounds: result.raster_bounds,
      densityRange: result.density_range,
      reportMetrics: result.report_metrics,
    };
    await dbConnect();
    const prediction = await BiomassPrediction.create({
      ownerId: user.id, survey, expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });
    return NextResponse.json({ ...result, predictionId: prediction.id });
  } catch (error) {
    console.error("Prediction request failed", { name: error.name });
    if (error.name === "TimeoutError") return failure("The prediction took too long. Try a smaller area.", 504);
    return failure("Could not process the prediction. Try again later.", 502);
  }
}
