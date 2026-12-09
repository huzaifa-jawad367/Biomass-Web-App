from fastapi import Depends, FastAPI, HTTPException
from fastapi.responses import JSONResponse
import torch
import numpy as np
import cv2
from src.models import UnetVFLOW
import argparse
import uvicorn
import sys
import os
from pathlib import Path
import ee
import geemap
from datetime import datetime
from dateutil.relativedelta import relativedelta
import tempfile
import base64
import rasterio
from rasterio.features import geometry_mask
from rasterio.transform import array_bounds
from rasterio.warp import Resampling, calculate_default_transform, reproject, transform_bounds, transform_geom
from prediction_guard import (
    read_prediction_request, reserve_prediction, validate_polygon, validate_raster_size,
)

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

app = FastAPI(
    title="Biomass Prediction API",
    description="API for predicting biomass using satellite imagery",
    version="1.0.0"
)

# Initialize Earth Engine
try:
    ee.Initialize(project=os.environ.get("EARTH_ENGINE_PROJECT"))
except Exception as e:
    print(f"Error initializing Earth Engine: {str(e)}")
    print("Please authenticate Earth Engine first using: earthengine authenticate")

# BioMassters feature order: ascending VV/VH, descending VV/VH, ten
# Sentinel-2 reflectance bands, then cloud probability.
PATCH_SIZE = 256
IMAGERY_YEAR = 2023
SAR_MIN = np.array([-25, -62, -25, -60], dtype=np.float32)
SAR_MAX = np.array([29, 28, 30, 22], dtype=np.float32)
OPTICAL_MAX = np.array(
    [19616, 18400, 17536, 17097, 16928, 16768, 16593, 16492, 15401, 15226, 255],
    dtype=np.float32,
)
OPTICAL_BANDS = ["B2", "B3", "B4", "B5", "B6", "B7", "B8", "B8A", "B11", "B12"]
RADAR_BANDS = ["VV", "VH"]
S2_BANDS = OPTICAL_BANDS + ["probability"]


class PredictionUnavailable(ValueError):
    pass


def normalize_month(raw):
    radar_data, optical_data = raw[:4], raw[4:]
    radar_valid = np.isfinite(radar_data) & (radar_data != -9999)
    optical_valid = np.isfinite(optical_data) & (optical_data != 0)
    radar_data = np.where(radar_valid, radar_data, SAR_MIN[:, None, None])
    radar_data = (radar_data - SAR_MIN[:, None, None]) / (SAR_MAX - SAR_MIN)[:, None, None]
    optical_data = np.where(optical_valid, optical_data, 0) / OPTICAL_MAX[:, None, None]
    return np.concatenate([radar_data, optical_data]), bool(radar_valid.any() or optical_valid.any())


def get_monthly_images(coordinates, output_dir):
    roi = ee.Geometry.Polygon(coordinates)
    frames = []
    available = []
    grid = None
    start = datetime(IMAGERY_YEAR, 1, 1)

    for month in range(12):
        begin = (start + relativedelta(months=month)).strftime("%Y-%m-%d")
        end = (start + relativedelta(months=month + 1)).strftime("%Y-%m-%d")
        radar = (ee.ImageCollection("COPERNICUS/S1_GRD")
                 .filterBounds(roi).filterDate(begin, end)
                 .filter(ee.Filter.eq("instrumentMode", "IW"))
                 .filter(ee.Filter.listContains("transmitterReceiverPolarisation", "VV"))
                 .filter(ee.Filter.listContains("transmitterReceiverPolarisation", "VH"))
                 .select(RADAR_BANDS))
        radar_layers = []
        for orbit, suffix in (("ASCENDING", "asc"), ("DESCENDING", "desc")):
            orbit_images = radar.filter(ee.Filter.eq("orbitProperties_pass", orbit))
            empty = ee.Image.constant([-9999, -9999]).rename(RADAR_BANDS)
            layer = ee.Image(ee.Algorithms.If(orbit_images.size(), orbit_images.mean(), empty))
            radar_layers.append(layer.unmask(-9999, False).rename([f"VV_{suffix}", f"VH_{suffix}"]))

        clouds = (ee.ImageCollection("COPERNICUS/S2_CLOUD_PROBABILITY")
                  .filterBounds(roi).filterDate(begin, end))
        optical = (ee.ImageCollection("COPERNICUS/S2_SR_HARMONIZED")
                   .filterBounds(roi).filterDate(begin, end)
                   .linkCollection(clouds, ["probability"])
                   .sort("CLOUDY_PIXEL_PERCENTAGE"))
        empty = ee.Image.constant([0] * len(S2_BANDS)).rename(S2_BANDS)
        optical_layer = ee.Image(ee.Algorithms.If(
            optical.size(), optical.first(), empty,
        )).select(S2_BANDS).unmask(0, False)

        stack = radar_layers[0].addBands(radar_layers[1]).addBands(optical_layer).toFloat()
        path = Path(output_dir) / f"{month + 1:02d}.tif"
        geemap.ee_export_image(stack, filename=str(path), scale=10, crs="EPSG:4326", region=roi, file_per_band=False)
        if not path.is_file():
            raise RuntimeError(f"Could not download Earth Engine imagery for {begin[:7]}.")

        with rasterio.open(path) as raster:
            validate_raster_size(raster.width, raster.height)
            month_grid = raster.crs, raster.transform, raster.bounds, raster.shape
            if grid is not None and month_grid != grid:
                raise RuntimeError("Earth Engine returned imagery on different grids.")
            grid = month_grid
            raw = raster.read(masked=True, out_dtype="float32").filled(np.nan)
        frame, has_imagery = normalize_month(raw)
        frames.append(frame)
        available.append(has_imagery)

    return np.stack(frames).astype(np.float32), np.logical_not(available), grid


def load_model():
    path = Path(os.environ.get(
        "BIOMASS_MODEL_WEIGHTS",
        Path(__file__).resolve().parent / "models" / "biomassters-efficientnetv2-l-weights.pth",
    ))
    try:
        weights = torch.load(path, map_location="cpu", weights_only=True)
        args = argparse.Namespace(
            backbone="tf_efficientnetv2_l.in21k",
            pretrained=False,
            in_channels=15,
            out_indices=[0, 1, 2, 3, 4],
            dec_channels=[384, 368, 352, 336, 320],
            dec_attn_type="scse",
            n_classes=1,
        )
        loaded = UnetVFLOW(args)
        loaded.load_state_dict(weights, strict=True)
        print(f"Loaded trained biomass weights from {path.name}")
        return loaded.eval()
    except (OSError, RuntimeError, ValueError) as error:
        print(f"Error loading biomass model: {error}")
        return None


model = load_model()


def predict_map(frames, missing_months, batch_size):
    if missing_months.all():
        raise PredictionUnavailable("No usable satellite imagery was found. Try another area.")
    if batch_size < 1:
        raise ValueError("Batch size must be positive.")

    _, _, height, width = frames.shape
    positions = [(y, x) for y in range(0, height, PATCH_SIZE) for x in range(0, width, PATCH_SIZE)]
    biomass = np.empty((height, width), dtype=np.float32)

    # Limit CPU batches so the large EfficientNet encoder can run on a desktop.
    batch_size = min(batch_size, 2)
    for start in range(0, len(positions), batch_size):
        batch_positions = positions[start:start + batch_size]
        patches = []
        for y, x in batch_positions:
            patch = frames[:, :, y:y + PATCH_SIZE, x:x + PATCH_SIZE]
            pad_y, pad_x = PATCH_SIZE - patch.shape[-2], PATCH_SIZE - patch.shape[-1]
            patches.append(np.pad(patch, ((0, 0), (0, 0), (0, pad_y), (0, pad_x))))
        inputs = torch.from_numpy(np.stack(patches))
        masks = torch.from_numpy(missing_months).expand(len(patches), -1)
        with torch.inference_mode():
            predictions = model(inputs, masks).numpy()
        for (y, x), prediction in zip(batch_positions, predictions):
            h, w = min(PATCH_SIZE, height - y), min(PATCH_SIZE, width - x)
            biomass[y:y + h, x:x + w] = prediction[0, :h, :w]

    return biomass


def encode_density_raster(biomass, valid, minimum, maximum):
    normalized = np.zeros(biomass.shape, dtype=np.uint8)
    if maximum > minimum:
        normalized[valid] = np.rint((biomass[valid] - minimum) / (maximum - minimum) * 255).astype(np.uint8)
    colors = cv2.applyColorMap(normalized, cv2.COLORMAP_VIRIDIS)
    image = cv2.cvtColor(colors, cv2.COLOR_BGR2BGRA)
    image[..., 3] = valid.astype(np.uint8) * 255
    success, png_buffer = cv2.imencode(".png", image)
    if not success:
        raise RuntimeError("Could not encode the biomass raster as PNG.")
    return base64.b64encode(png_buffer).decode("ascii")


def render_biomass(reconstructed_map, coordinates, grid):
    # Use the magnitude of each prediction for both statistics and raster colors.
    biomass_map = np.abs(reconstructed_map)
    crs, affine, bounds, shape = grid
    polygon = transform_geom("EPSG:4326", crs, {"type": "Polygon", "coordinates": coordinates})
    inside = geometry_mask([polygon], out_shape=shape, transform=affine, invert=True)
    valid = inside & np.isfinite(biomass_map)
    values = biomass_map[valid].astype(np.float64)
    if not values.size:
        raise PredictionUnavailable("The model could not estimate biomass for this area. Try another area.")

    minimum, maximum = values.min(), values.max()
    # The browser stretches a GroundOverlay in Web Mercator coordinates.
    mercator = "EPSG:3857"
    overlay_affine, width, height = calculate_default_transform(crs, mercator, shape[1], shape[0], *bounds)
    validate_raster_size(width, height)
    overlay = np.full((height, width), np.nan, dtype=np.float32)
    reproject(
        source=np.where(valid, biomass_map, np.nan), destination=overlay,
        src_transform=affine, src_crs=crs, src_nodata=np.nan,
        dst_transform=overlay_affine, dst_crs=mercator, dst_nodata=np.nan,
        resampling=Resampling.nearest,
    )
    overlay_valid = np.isfinite(overlay)
    west, south, east, north = transform_bounds(
        mercator, "EPSG:4326", *array_bounds(height, width, overlay_affine)
    )
    return (
        float(values.mean()),
        encode_density_raster(biomass_map, valid, minimum, maximum),
        encode_density_raster(overlay, overlay_valid, minimum, maximum),
        {"west": west, "south": south, "east": east, "north": north},
        {"min": float(minimum), "max": float(maximum)},
        {
            "imageryYear": IMAGERY_YEAR,
            "medianDensity": float(np.median(values)),
            "validPixels": int(valid.sum()),
            "parcelPixels": int(inside.sum()),
        },
    )


@app.post("/predict")
def predict_biomass(prediction_request=Depends(read_prediction_request)):
    user_id, polygon = prediction_request
    area_km2 = validate_polygon(polygon)
    if model is None:
        raise HTTPException(status_code=503, detail="Biomass prediction needs the trained model checkpoint.")

    try:
        with reserve_prediction(user_id), tempfile.TemporaryDirectory() as temp_dir:
            frames, missing_months, grid = get_monthly_images(polygon, temp_dir)
            reconstructed_map = predict_map(frames, missing_months, batch_size=2)
            average_biomass, native_raster, encoded_image, bounds, density_range, report_metrics = render_biomass(
                reconstructed_map, polygon, grid
            )

            return JSONResponse({
                "biomass": average_biomass,
                "area_km2": area_km2,
                "raster_map": encoded_image,
                "native_raster": native_raster,
                "raster_bounds": bounds,
                "density_range": density_range,
                "report_metrics": report_metrics,
                "message": "Prediction successful"
            })

    except HTTPException:
        raise
    except PredictionUnavailable as e:
        raise HTTPException(status_code=422, detail=str(e)) from e
    except Exception as e:
        print(f"Error during prediction: {str(e)}")
        raise HTTPException(status_code=500, detail="Biomass prediction failed. Try again in a moment.") from e

@app.get("/")
async def root():
    return {"message": "Welcome to the Biomass Prediction API"}

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8000)

