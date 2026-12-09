import assert from "node:assert/strict";
import { test } from "node:test";
import { createBiomassReportPdf } from "../lib/biomassReportPdf.mjs";

const imageUrl = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWNwYQz5DwACvwGZXfgiVAAAAABJRU5ErkJggg==";

test("creates a single-page PDF with the parcel raster embedded at its native resolution", () => {
  const pdf = createBiomassReportPdf({
    facts: {
      area: 0.0004, meanDensity: 5, range: { min: 5, max: 5 },
      metrics: { imageryYear: 2023, medianDensity: 5, validPixels: 1, parcelPixels: 1 },
    },
    report: { interpretation: "The model returned the same density for every included pixel.", source: "template", fallback: true },
    imageUrl,
    viridis: true,
  });
  const output = pdf.output();
  assert.equal(pdf.getNumberOfPages(), 1);
  assert.match(output, /^%PDF-/);
  assert.match(output, /\/Subtype \/Image\s+\/Width 1\s+\/Height 1/);
});

test("exports available facts when an older report lacks a raster, range, or interpretation", () => {
  const pdf = createBiomassReportPdf({ facts: { area: 0.29, meanDensity: 59.4 } });
  assert.equal(pdf.getNumberOfPages(), 1);
  assert.match(pdf.output(), /^%PDF-/);
  assert.doesNotMatch(pdf.output(), /\/Subtype \/Image/);
});
