import nodemailer from "nodemailer";
import mongoose from "mongoose";
import { NextResponse } from "next/server";
import dbConnect from "../../../lib/dbConnect";
import { JsonBodyError, readBoundedJson } from "../../../lib/boundedJson";
import Biomass from "../../../models/Biomass";
import BiomassPrediction from "../../../models/BiomassPrediction";
import { reserveReportSend } from "../../../models/ReportSendQuota";
import { createClient } from "../../../utils/supabase/server";

const pngSignature = "89504e470d0a1a0a";
const pngPrefix = "data:image/png;base64,";
const maxImageBytes = 2 * 1024 * 1024;

function getMailConfig() {
  const host = process.env.EMAIL_HOST || process.env.SMTP_HOST;
  const port = Number(process.env.EMAIL_PORT || process.env.SMTP_PORT || 465);
  const user = process.env.EMAIL_USER || process.env.SMTP_USER;
  const pass = process.env.EMAIL_PASS || process.env.SMTP_PASSWORD;
  const from = process.env.EMAIL_FROM || process.env.SMTP_FROM || user;
  const localDevelopment = process.env.NODE_ENV === "development" && ["127.0.0.1", "localhost", "::1"].includes(host);

  if (!host || !Number.isInteger(port) || port < 1 || port > 65535 || !from ||
      (!localDevelopment && (!user || !pass))) return null;

  return {
    from,
    transport: {
      host, port, secure: port === 465, requireTLS: port !== 465 && !localDevelopment,
      auth: user && pass ? { user, pass } : undefined,
      connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
    },
  };
}

const failure = (message, status) => NextResponse.json({ success: false, message }, { status });

export async function POST(request) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.id || !user.email) return failure("Sign in to send a biomass report.", 401);

  let body;
  try {
    body = await readBoundedJson(request, 1024);
  } catch (error) {
    if (error instanceof JsonBodyError) return failure(error.message, error.status);
    throw error;
  }
  const { predictionId, surveyId } = body ?? {};
  const id = surveyId ?? predictionId;
  if ((surveyId != null && predictionId != null) || typeof id !== "string" || !mongoose.isObjectIdOrHexString(id)) {
    return failure("Select a verified biomass result before sending the report.", 400);
  }

  const config = getMailConfig();
  if (!config) return failure("Email delivery is not configured on the server.", 503);

  let report;
  try {
    await dbConnect();
    report = surveyId
      ? await Biomass.findOne({ _id: id, ownerId: user.id, verifiedPrediction: true }).lean()
      : (await BiomassPrediction.findOne({ _id: id, ownerId: user.id, expiresAt: { $gt: new Date() } }).lean())?.survey;
    if (!report) return failure("Verified result unavailable. Recalculate before sending the report.", 404);
  } catch {
    return failure("Could not load the report. Try again later.", 503);
  }
  const { area, biomass, coordinates } = report;
  const imageUrl = report.nativeRasterUrl ?? report.imageUrl;
  if (!imageUrl?.startsWith(pngPrefix) || imageUrl.length > pngPrefix.length + Math.ceil(maxImageBytes / 3) * 4) {
    return failure("The report does not contain a usable PNG image.", 400);
  }
  const image = Buffer.from(imageUrl.slice(pngPrefix.length), "base64");
  if (image.length > maxImageBytes || image.toString("hex", 0, 8) !== pngSignature) {
    return failure("The report does not contain a usable PNG image.", 400);
  }
  try {
    if (!await reserveReportSend(user.id)) return failure("The daily report send limit has been reached.", 429);
  } catch {
    return failure("Email delivery is temporarily unavailable.", 503);
  }

  try {
    const transporter = nodemailer.createTransport(config.transport);
    const info = await transporter.sendMail({
      from: config.from,
      to: user.email,
      subject: "AI-ForCaST biomass report",
      text: [
        "Biomass calculation report",
        "Area: " + area.toFixed(4) + " km²",
        "Mean biomass density: " + biomass.toFixed(2) + " t/ha",
        "",
        "Selected coordinates:",
        ...coordinates.map(({ lat, lng }) => lat.toFixed(6) + ", " + lng.toFixed(6)),
        "",
        "The biomass raster is attached.",
      ].join("\n"),
      attachments: [{ filename: "biomass-raster.png", content: image, contentType: "image/png" }],
    });
    if (!info.accepted.length) return failure("The mail server did not accept the report.", 502);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Biomass SMTP delivery failed", { code: error.code, responseCode: error.responseCode });
    if (error.code === "EAUTH") {
      return failure("The mail provider rejected the server credentials. Update the SMTP credentials and try again.", 502);
    }
    return failure("The mail server could not send this report. Try again later.", 502);
  }
}
