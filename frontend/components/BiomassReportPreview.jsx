"use client";

import Image from "next/image";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "./ui/dialog";

const density = (value) => value.toFixed(2);
const count = new Intl.NumberFormat("en-US");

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
  const report = preview?.report;
  const facts = report?.facts ?? preview?.facts;
  const { metrics, range } = facts ?? {};
  const modelLabel = report?.source === "openai" ? "OpenAI selected this interpretation"
    : report?.source === "local" ? "Local model selected this interpretation" : "Template interpretation";
  const imageUrl = preview?.result.imageUrl;
  const hasHeatmap = imageUrl?.startsWith("data:image/png;base64,");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] w-[calc(100%-2rem)] max-w-4xl overflow-y-auto bg-slate-50 p-0 text-slate-900">
        <div className="space-y-1 border-b border-emerald-100 bg-emerald-50 px-6 py-5 pr-12">
          <DialogTitle className="text-2xl">Biomass report</DialogTitle>
          <DialogDescription className="text-slate-700">
            Aboveground biomass estimated from Sentinel satellite imagery.
          </DialogDescription>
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
                {hasHeatmap ? (
                  <div className="h-56 bg-slate-950 p-5">
                    <div className="relative h-full w-full">
                      <Image src={imageUrl} alt="Modeled biomass density across the selected parcel" fill
                        unoptimized className="object-contain" />
                    </div>
                  </div>
                ) : (
                  <div className="grid h-56 place-items-center bg-slate-100 p-6 text-center text-sm text-slate-600">
                    This saved result has no previewable heatmap. Recalculate to generate one.
                  </div>
                )}
                <figcaption className="space-y-2 px-4 py-3 text-sm">
                  <p className="font-medium">Modeled density (t/ha)</p>
                  {range ? (
                    <>
                      <div aria-hidden="true" className="h-2 rounded-full" style={{
                        background: range.min === range.max
                          ? "#000080"
                          : "linear-gradient(to right, #000080, #00e0ff, #ffff00, #800000)",
                      }} />
                      <div className="flex justify-between tabular-nums">
                        <span>Min {density(range.min)}</span><span>Max {density(range.max)}</span>
                      </div>
                    </>
                  ) : <p className="text-slate-600">The density range was not stored with this result.</p>}
                  {metrics && (
                    <p className="text-slate-600">
                      {count.format(metrics.validPixels)} of {count.format(metrics.parcelPixels)} parcel pixels contributed to the estimate.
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
                    <p className="mt-4 text-xs font-medium text-slate-500">{modelLabel}</p>
                    {report.fallback && <p className="mt-1 text-xs text-slate-500">The template was used because model selection was unavailable.</p>}
                  </>
                ) : <p className="mt-3 text-sm text-slate-600" role="status">Preparing the interpretation…</p>}
              </section>
            </div>
            <section className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
              <h3 className="font-semibold">How to read this estimate</h3>
              <p className="mt-1">
                This is a model estimate and has not been independently validated against field measurements for this parcel.
                The BioMassters benchmark used Finnish forests. Accuracy may differ in other regions.
              </p>
            </section>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
