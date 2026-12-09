"use client";

import Image from "next/image";
import { useState } from "react";
import { Button } from "./ui/button";
import DensityLegend from "./DensityLegend";
import {
  count, density, estimateCaveat, fallbackNotice, missingRange, missingRaster,
  reportDescription, reportModelLabel,
} from "../lib/biomassReportPresentation.mjs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "./ui/dialog";

function Metric({ label, value, unit }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
      <dt className="text-sm text-slate-600">{label}</dt>
      <dd className="mt-1 text-xl font-semibold tabular-nums text-slate-900">
        {value} {unit && <span className="text-sm font-medium text-slate-600">{unit}</span>}
      </dd>
    </div>
  );
}

export default function BiomassReportPreview({ open, onOpenChange, preview }) {
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(null);
  const report = preview?.report;
  const facts = report?.facts ?? preview?.facts;
  const { metrics, range } = facts ?? {};
  const nativeRasterUrl = preview?.result.nativeRasterUrl;
  const imageUrl = nativeRasterUrl ?? preview?.result.imageUrl;
  const hasRaster = imageUrl?.startsWith("data:image/png;base64,");

  async function exportPdf() {
    setExporting(true);
    setExportError(null);
    try {
      const { createBiomassReportPdf } = await import("../lib/biomassReportPdf.mjs");
      createBiomassReportPdf({ facts, report, imageUrl, viridis: Boolean(nativeRasterUrl) }).save("biomass-report.pdf");
    } catch {
      setExportError("Could not export the PDF. Try again.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => {
      if (!nextOpen) setExportError(null);
      onOpenChange(nextOpen);
    }}>
      <DialogContent className="max-h-[92dvh] w-[calc(100%-2rem)] max-w-4xl overflow-y-auto bg-slate-50 p-0 text-slate-900">
        <div className="space-y-1 border-b border-emerald-100 bg-emerald-50 px-6 py-5 pr-12">
          <DialogTitle className="text-2xl">Biomass report</DialogTitle>
          <DialogDescription className="text-slate-700">
            {reportDescription}
          </DialogDescription>
          {facts && (
            <Button type="button" size="sm" className="mt-2" onClick={exportPdf}
              disabled={exporting || (!report && !preview.error)}>
              {exporting ? "Exporting PDF…" : "Export PDF"}
            </Button>
          )}
          {exportError && <p role="alert" className="text-sm text-red-700">{exportError}</p>}
        </div>
        {facts && (
          <div className="space-y-5 px-6 pb-6">
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Metric label="Parcel area" value={facts.area.toFixed(4)} unit="km²" />
              <Metric label="Mean biomass density" value={density(facts.meanDensity)} unit="t/ha" />
              {metrics && <Metric label="Median density" value={density(metrics.medianDensity)} unit="t/ha" />}
              <Metric label="Imagery year" value={metrics?.imageryYear ?? "Unavailable"} />
            </dl>
            <div className="grid gap-5 md:grid-cols-2">
              <figure className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                {hasRaster ? (
                  <div className="h-56 bg-slate-950 p-5">
                    <div className="relative h-full w-full">
                      <Image src={imageUrl} alt="Modeled biomass density across the selected parcel" fill
                        unoptimized className="object-contain [image-rendering:pixelated]" />
                    </div>
                  </div>
                ) : (
                  <div className="grid h-56 place-items-center bg-slate-100 p-6 text-center text-sm text-slate-600">
                    {missingRaster}
                  </div>
                )}
                <figcaption className="space-y-2 px-4 py-3 text-sm">
                  <p className="font-medium">Modeled density (t/ha)</p>
                  {range ? (
                    <DensityLegend range={range} barClassName="h-2 rounded-full" showLabels viridis={Boolean(nativeRasterUrl)} />
                  ) : <p className="text-slate-600">{missingRange}</p>}
                  {metrics && (
                    <p className="text-slate-600">
                      {count.format(metrics.validPixels)} of {count.format(metrics.parcelPixels)} parcel pixels have a model estimate.
                    </p>
                  )}
                </figcaption>
              </figure>
              <section className="rounded-xl border border-slate-200 bg-white p-5" aria-live="polite">
                <h3 className="text-lg font-semibold">Interpretation</h3>
                {preview.error ? (
                  <p className="mt-3 text-sm text-red-700" role="alert">{preview.error}</p>
                ) : report ? (
                  <>
                    <p className="mt-3 text-sm leading-6 text-slate-700">{report.interpretation}</p>
                    <p className="mt-4 text-xs font-medium text-slate-500">{reportModelLabel(report.source)}</p>
                    {report.fallback && <p className="mt-1 text-xs text-slate-500">{fallbackNotice}</p>}
                  </>
                ) : <p className="mt-3 text-sm text-slate-600" role="status">Preparing the interpretation…</p>}
              </section>
            </div>
            <section className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
              <h3 className="font-semibold">How to read this estimate</h3>
              <p className="mt-1">
                {estimateCaveat}
              </p>
            </section>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
