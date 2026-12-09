import { jsPDF } from "jspdf";
import {
  count, density, densityPalettes, estimateCaveat, fallbackNotice,
  missingRange, missingRaster, reportDescription, reportModelLabel,
} from "./biomassReportPresentation.mjs";

export function createBiomassReportPdf({ facts, report, imageUrl, viridis }) {
  const pdf = new jsPDF({ compress: true });
  pdf.setProperties({ title: "Biomass report", subject: reportDescription });
  pdf.setLanguage("en");
  const left = 17;
  const width = 176;
  const { metrics, range } = facts;

  function text(value, x, y, size = 11, style = "normal", maxWidth = width) {
    pdf.setFont("helvetica", style).setFontSize(size).setTextColor("#172437");
    const lines = pdf.splitTextToSize(value, maxWidth);
    pdf.text(lines, x, y);
    return y + lines.length * size * 0.4057;
  }

  pdf.setFillColor("#e8f5ed").rect(0, 0, 210, 44, "F");
  text("Biomass report", left, 24, 24, "bold");
  text(reportDescription, left, 34);

  const summary = [
    ["Parcel area", `${facts.area.toFixed(4)} km²`],
    ["Mean biomass density", `${density(facts.meanDensity)} t/ha`],
    ["Median density", metrics ? `${density(metrics.medianDensity)} t/ha` : "Unavailable"],
    ["Imagery year", String(metrics?.imageryYear ?? "Unavailable")],
  ];
  summary.forEach(([label, value], index) => {
    const x = left + index * 44;
    text(label, x, 57, 9);
    text(value, x, 65, 13, "bold");
  });

  text("Modeled density (t/ha)", left, 81, 13, "bold");
  let y = 90;
  if (imageUrl?.startsWith("data:image/png;base64,")) {
    const image = pdf.getImageProperties(imageUrl);
    const scale = Math.min(width / image.width, 104 / image.height);
    const imageWidth = image.width * scale;
    const imageHeight = image.height * scale;
    pdf.setFillColor("#f1f5f9").rect(left, y, width, 104, "F");
    pdf.addImage(imageUrl, "PNG", left + (width - imageWidth) / 2, y + (104 - imageHeight) / 2, imageWidth, imageHeight);
    y += 111;
  } else {
    y = text(missingRaster, left, y) + 3;
  }

  if (range) {
    const palette = densityPalettes[viridis ? "viridis" : "legacy"].map(color =>
      color.slice(1).match(/../g).map(channel => parseInt(channel, 16)));
    const steps = 128;
    for (let step = 0; step < steps; step++) {
      const position = range.min === range.max ? 0 : step * (palette.length - 1) / (steps - 1);
      const start = Math.min(Math.floor(position), palette.length - 2);
      const color = palette[start].map((channel, index) =>
        Math.round(channel + (palette[start + 1][index] - channel) * (position - start)));
      pdf.setFillColor(...color).rect(left + step * width / steps, y, width / steps + 0.02, 3, "F");
    }
    text(`Min ${density(range.min)}`, left, y + 8, 9);
    pdf.text(`Max ${density(range.max)}`, left + width, y + 8, { align: "right" });
    y += 13;
  } else {
    y = text(missingRange, left, y, 9) + 2;
  }
  if (metrics) {
    y = text(`${count.format(metrics.validPixels)} of ${count.format(metrics.parcelPixels)} parcel pixels have a model estimate.`, left, y, 9);
  }

  y = text("Interpretation", left, y + 7, 12, "bold");
  y = text(report?.interpretation ?? "The interpretation was unavailable when this report was exported.", left, y + 2, 10);
  if (report) y = text(reportModelLabel(report.source), left, y + 1, 9);
  if (report?.fallback) y = text(fallbackNotice, left, y + 1, 9);
  y = text("How to read this estimate", left, y + 7, 12, "bold");
  text(estimateCaveat, left, y + 2, 10);
  return pdf;
}
