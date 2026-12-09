"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { toast } from "sonner";
import { Button } from "./ui/button";
import BiomassReportPreview from "./BiomassReportPreview";
import DensityLegend from "./DensityLegend";
import { loadGoogleMaps } from "../lib/googleMaps";

const areaLimit = 2;
const density = (value) => Number.isFinite(value) ? value.toFixed(2) : "—";

async function readResponse(response) {
  const body = await response.json();
  if (!response.ok) {
    const message = body.message || body.detail;
    throw new Error(typeof message === "string" ? message : "The request could not be completed.");
  }
  return body;
}

export default function DrawingMap({ initialSurvey }) {
  const mapRef = useRef(null);
  const [map, setMap] = useState(null);
  const [mapError, setMapError] = useState(null);
  const [drawingMode, setDrawingMode] = useState(null);
  const [points, setPoints] = useState([]);
  const [regions, setRegions] = useState([]);
  const [area, setArea] = useState(null);
  const [overlayVisible, setOverlayVisible] = useState(false);
  const [operation, setOperation] = useState(null);
  const [error, setError] = useState(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [preview, setPreview] = useState(null);
  const opening = useRef(null);

  useEffect(() => {
    let active = true;
    loadGoogleMaps().then(async (maps) => {
      const [{ Map }] = await Promise.all([maps.importLibrary("maps"), maps.importLibrary("geometry")]);
      if (!active) return;
      setMap(new Map(mapRef.current, {
        center: { lat: 30.1575, lng: 71.5249 },
        zoom: 8,
        mapTypeId: "satellite",
        clickableIcons: false,
      }));
    }).catch((failure) => {
      if (active) setMapError(failure.message);
    });
    return () => { active = false; opening.current?.abort(); };
  }, []);

  const refreshRegions = useCallback(async (signal) => {
    try {
      const { data } = await readResponse(await fetch("/api/biomass?view=regions", { signal }));
      setRegions(data);
    } catch {
      if (!signal?.aborted) toast.error("Could not load saved survey outlines.");
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    refreshRegions(controller.signal);
    return () => controller.abort();
  }, [refreshRegions]);

  const openSurvey = useCallback(async (id, zoom = false) => {
    opening.current?.abort();
    const controller = new AbortController();
    opening.current = controller;
    setOperation("opening");
    setError(null);
    try {
      const { data } = await readResponse(await fetch("/api/biomass?id=" + encodeURIComponent(id), {
        signal: controller.signal,
      }));
      if (controller.signal.aborted) return;
      const maps = window.google.maps;
      const bounds = Number.isFinite(data.rasterBounds?.north) ? data.rasterBounds : null;
      setDrawingMode(null);
      setArea({
        coordinates: data.coordinates,
        size: data.area ?? maps.geometry.spherical.computeArea(data.coordinates) / 1e6,
        result: {
          biomass: data.biomass,
          imageUrl: data.imageUrl,
          nativeRasterUrl: data.nativeRasterUrl,
          bounds,
          range: Number.isFinite(data.densityRange?.min) && Number.isFinite(data.densityRange?.max)
            ? data.densityRange : null,
          metrics: Number.isFinite(data.reportMetrics?.imageryYear) ? data.reportMetrics : null,
          verifiedPrediction: data.verifiedPrediction === true,
        },
        savedId: data._id,
      });
      setOverlayVisible(Boolean(bounds && !data.nativeRasterUrl));
      if (zoom) {
        const bounds = new maps.LatLngBounds();
        for (const point of data.coordinates) bounds.extend(point);
        map.fitBounds(bounds, 100);
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure.message);
    } finally {
      if (!controller.signal.aborted) setOperation(null);
    }
  }, [map]);

  useEffect(() => {
    if (map && typeof initialSurvey === "string") openSurvey(initialSurvey, true);
  }, [map, initialSurvey, openSurvey]);

  useEffect(() => {
    if (!map || !drawingMode) return;
    const listener = map.addListener("click", ({ latLng }) => {
      if (!latLng) return;
      setPoints((current) => drawingMode === "rectangle" && current.length === 2
        ? [latLng.toJSON()]
        : [...current, latLng.toJSON()]);
    });
    return () => listener.remove();
  }, [map, drawingMode]);

  const selection = useMemo(() => {
    if (drawingMode !== "rectangle" || points.length !== 2) return points;
    const [first, second] = points;
    return [first, { lat: first.lat, lng: second.lng }, second, { lat: second.lat, lng: first.lng }];
  }, [drawingMode, points]);
  const canSelect = drawingMode === "rectangle" ? points.length === 2 : points.length >= 3;

  useEffect(() => {
    if (!map || !drawingMode) return;
    const preview = new window.google.maps.Polygon({
      map, paths: selection, clickable: false, strokeColor: "#6ee7b7",
      fillColor: "#34d399", fillOpacity: 0.23, strokeWeight: 2,
    });
    return () => preview.setMap(null);
  }, [map, drawingMode, selection]);

  useEffect(() => {
    if (!map || drawingMode) return;
    const boundaries = regions.filter(region => region._id !== area?.savedId)
      .filter(region => region.coordinates.length >= 3)
      .map(region => {
        const polygon = new window.google.maps.Polygon({
          map, paths: region.coordinates, clickable: !operation,
          strokeColor: "#93c5fd", fillColor: "#60a5fa", fillOpacity: 0.18, strokeWeight: 2,
        });
        const click = polygon.addListener("click", () => openSurvey(region._id));
        return () => { click.remove(); polygon.setMap(null); };
      });
    return () => boundaries.forEach(remove => remove());
  }, [area?.savedId, drawingMode, map, openSurvey, operation, regions]);

  useEffect(() => {
    if (!map || !area || drawingMode) return;
    const border = new window.google.maps.Polygon({
      map, paths: area.coordinates, clickable: Boolean(area.result?.bounds),
      strokeColor: "#6ee7b7", fillColor: "#34d399", fillOpacity: overlayVisible ? 0 : 0.18,
      strokeWeight: 2, zIndex: 2,
    });
    const click = border.addListener("click", () => setOverlayVisible(true));
    return () => { click.remove(); border.setMap(null); };
  }, [area, drawingMode, map, overlayVisible]);

  useEffect(() => {
    if (!map || drawingMode || !overlayVisible || !area?.result?.bounds || !area.result.imageUrl) return;
    const overlay = new window.google.maps.GroundOverlay(area.result.imageUrl, area.result.bounds, {
      opacity: 0.78, clickable: false,
    });
    overlay.setMap(map);
    return () => overlay.setMap(null);
  }, [area?.result, drawingMode, map, overlayVisible]);

  const beginDrawing = (mode) => {
    setPoints([]);
    setDrawingMode(mode);
    setError(null);
  };

  const finishDrawing = () => {
    const size = window.google.maps.geometry.spherical.computeArea(selection) / 1e6;
    if (!(size > 0)) {
      toast.warning("Choose an area with distinct corners.");
      return;
    }
    setArea({ coordinates: selection, size, result: null, savedId: null });
    setOverlayVisible(false);
    setDrawingMode(null);
  };

  const calculate = async () => {
    if (!area || operation) return;
    if (area.size > areaLimit) {
      toast.warning("Choose an area of 2 km² or less.");
      return;
    }
    setOperation("calculating");
    setError(null);
    try {
      const prediction = await readResponse(await fetch("/api/predict", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ coordinates: area.coordinates }),
      }));
      if (!prediction.raster_bounds || !prediction.raster_map || !Number.isFinite(prediction.biomass)) {
        throw new Error("The prediction server did not return a georeferenced raster.");
      }
      setArea({
        ...area, size: prediction.area_km2, savedId: null,
        result: {
          predictionId: prediction.predictionId,
          biomass: prediction.biomass,
          imageUrl: "data:image/png;base64," + prediction.raster_map,
          nativeRasterUrl: prediction.native_raster ? "data:image/png;base64," + prediction.native_raster : null,
          bounds: prediction.raster_bounds,
          range: prediction.density_range,
          metrics: prediction.report_metrics ?? null,
        },
      });
      setOverlayVisible(!prediction.native_raster);
    } catch (failure) {
      setError(failure.message === "Failed to fetch"
        ? "Could not reach the prediction service."
        : failure.message);
    } finally {
      setOperation(null);
    }
  };

  const save = async () => {
    setOperation("saving");
    setError(null);
    try {
      const { data } = await readResponse(await fetch("/api/biomass", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ predictionId: area.result.predictionId }),
      }));
      setArea({ ...area, savedId: data._id });
      refreshRegions();
      toast.success("Survey saved.");
    } catch (failure) {
      setError(failure.message);
    } finally {
      setOperation(null);
    }
  };

  const sendEmail = async () => {
    setOperation("email");
    setError(null);
    try {
      await readResponse(await fetch("/api/sendEmail", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(area.savedId ? { surveyId: area.savedId } : { predictionId: area.result.predictionId }),
      }));
      toast.success("Biomass report sent.");
    } catch (failure) {
      setError(failure.message);
    } finally {
      setOperation(null);
    }
  };

  const generateReport = async () => {
    setReportOpen(true);
    if (preview?.result === area.result && preview.report) return;

    const facts = {
      area: area.size,
      meanDensity: area.result.biomass,
      range: area.result.range ?? null,
      metrics: area.result.metrics ?? null,
    };
    const draft = { facts, result: area.result };
    setPreview(draft);
    setOperation("report");
    try {
      const report = await readResponse(await fetch("/api/biomass-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(area.savedId ? { surveyId: area.savedId } : { predictionId: area.result.predictionId }),
      }));
      setPreview({ ...draft, report });
    } catch (failure) {
      setPreview({ ...draft, error: failure.message });
    } finally {
      setOperation(null);
    }
  };

  return (
    <div className="relative mx-2 w-full md:mx-32">
      <div className="flex flex-wrap items-center gap-2 rounded-t-lg border bg-white p-3">
        <Button size="sm" variant="outline" disabled={!map || Boolean(operation)} onClick={() => beginDrawing("polygon")}>Draw polygon</Button>
        <Button size="sm" variant="outline" disabled={!map || Boolean(operation)} onClick={() => beginDrawing("rectangle")}>Draw rectangle</Button>
        {drawingMode ? (
          <>
            <span className="text-sm">{drawingMode === "rectangle" ? "Click two opposite corners." : "Click each corner of the area."}</span>
            <Button size="sm" disabled={!canSelect} onClick={finishDrawing}>Select area</Button>
            <Button size="sm" variant="outline" onClick={() => setDrawingMode(null)}>Cancel</Button>
          </>
        ) : (
          <span className="text-sm text-slate-600">Draw an area or click a saved survey outline.</span>
        )}
      </div>
      <div className="relative">
        <div ref={mapRef} className="h-[65vh] min-h-80 w-full" />
        {overlayVisible && !drawingMode && area?.result?.range && (
          <div className="pointer-events-none absolute bottom-9 left-3 rounded bg-slate-950/85 px-3 py-2 text-xs text-white">
            <p>Biomass density (t/ha)</p>
            <DensityLegend range={area.result.range} barClassName="my-1.5 h-2 w-32 rounded"
              viridis={Boolean(area.result.nativeRasterUrl)} />
          </div>
        )}
      </div>
      {mapError && <p role="alert" className="border bg-white p-3 text-red-700">{mapError}</p>}
      {(area || operation === "opening" || error) && !drawingMode && (
        <section aria-label="Selected area" className="space-y-2 rounded-b-lg border bg-white p-4">
          {area && <p className="font-semibold">Selected area: {area.size.toFixed(4)} km²</p>}
          {operation === "opening" && <p role="status">Loading saved survey…</p>}
          {operation === "calculating" && <p role="status">Downloading satellite imagery and estimating biomass…</p>}
          {area?.result?.nativeRasterUrl && (
            <figure className="max-w-sm space-y-2">
              <div className="relative aspect-square w-full">
                <Image src={area.result.nativeRasterUrl} alt="Per-pixel biomass density raster" fill
                  unoptimized className="object-contain [image-rendering:pixelated]" />
              </div>
              <figcaption className="text-sm">
                <p>Biomass density (t/ha)</p>
                {area.result.range && <DensityLegend range={area.result.range} barClassName="my-1.5 h-2 rounded" viridis />}
              </figcaption>
            </figure>
          )}
          {area?.result && <p>Mean biomass density: {density(area.result.biomass)} t/ha</p>}
          {area?.result && !area.result.bounds && <p className="text-sm">Recalculate this survey to display its raster on the map.</p>}
          {error && <p role="alert" className="text-red-700">{error}</p>}
          {area && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={Boolean(operation)} onClick={calculate}>
                {area.result ? "Recalculate biomass" : "Calculate Biomass"}
              </Button>
              {area.result?.bounds && (
                <Button size="sm" variant="outline" onClick={() => setOverlayVisible(!overlayVisible)}>
                  {overlayVisible ? "Hide map overlay" : "Show map overlay"}
                </Button>
              )}
              <Button size="sm" variant="outline" disabled={Boolean(operation) || !area.result || Boolean(area.savedId)} onClick={save}>
                {area.savedId ? "Saved" : operation === "saving" ? "Saving…" : "Save survey"}
              </Button>
              <Button size="sm" disabled={Boolean(operation) || !(area.result?.predictionId || area.result?.verifiedPrediction)} onClick={generateReport}
                className="bg-emerald-700 text-white hover:bg-emerald-800">
                {preview?.result === area.result && preview?.report ? "View report" : "Generate report"}
              </Button>
              <Button size="sm" variant="outline" disabled={Boolean(operation) || !(area.result?.predictionId || area.result?.verifiedPrediction)} onClick={sendEmail}>
                {operation === "email" ? "Sending…" : "Send Email"}
              </Button>
            </div>
          )}
          {area?.savedId && !(area.result?.predictionId || area.result?.verifiedPrediction) && (
            <p className="text-sm">Recalculate this survey to generate or email a verified report.</p>
          )}
        </section>
      )}
      <BiomassReportPreview open={reportOpen} onOpenChange={setReportOpen} preview={preview} />
    </div>
  );
}
