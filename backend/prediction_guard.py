import hmac
import json
import math
import os
import time
from collections import deque
from contextlib import contextmanager
from threading import Lock
from uuid import UUID

from fastapi import HTTPException, Request
from pyproj import Geod
from shapely.geometry import Polygon

MAX_VERTICES = 128
MAX_AREA_M2 = 2_000_000
MAX_RASTER_SIDE = 512
MAX_RASTER_PIXELS = 65_536
MAX_BODY_BYTES = 16_384
GEOD = Geod(ellps="WGS84")


def validate_raster_size(width, height):
    if not (0 < width <= MAX_RASTER_SIDE and 0 < height <= MAX_RASTER_SIDE
            and width * height <= MAX_RASTER_PIXELS):
        raise HTTPException(422, "The parcel's raster is too large. Choose a more compact area.")


def validate_polygon(coordinates):
    if not isinstance(coordinates, list) or len(coordinates) != 1:
        raise HTTPException(422, "Select a single polygon without holes.")
    ring = coordinates[0]
    if not isinstance(ring, list) or not 4 <= len(ring) <= MAX_VERTICES + 1:
        raise HTTPException(422, f"Select a polygon with 3 to {MAX_VERTICES} vertices.")
    for point in ring:
        if (not isinstance(point, list) or len(point) != 2
                or any(type(value) not in (int, float) for value in point)
                or not (-180 <= point[0] <= 180 and -85 <= point[1] <= 85)):
            raise HTTPException(422, "The polygon contains invalid coordinates.")
    if ring[0] != ring[-1] or len({tuple(point) for point in ring[:-1]}) != len(ring) - 1:
        raise HTTPException(422, "The polygon must be closed and have distinct vertices.")

    polygon = Polygon(ring)
    west, south, east, north = polygon.bounds
    # The export is in EPSG:4326 at 10 m nominal scale. Allow padding
    # for pixel alignment and use equatorial metres per degree on both axes.
    width = math.ceil((east - west) * 111_320 / 10) + 2
    height = math.ceil((north - south) * 111_320 / 10) + 2
    validate_raster_size(width, height)
    area, _ = GEOD.geometry_area_perimeter(polygon)
    if not polygon.is_valid or not 0 < abs(area) <= MAX_AREA_M2:
        raise HTTPException(422, "Select a valid polygon of 2 km² or less.")
    return abs(area) / 1_000_000


async def read_prediction_request(request: Request):
    secret = os.environ.get("BIOMASS_API_TOKEN", "")
    if len(secret) < 32:
        raise HTTPException(503, "Prediction service authentication is not configured.")
    supplied = request.headers.get("authorization", "").encode("utf-8")
    if not hmac.compare_digest(supplied, f"Bearer {secret}".encode("utf-8")):
        raise HTTPException(401, "Prediction service credentials are required.")
    try:
        user_id = str(UUID(request.headers.get("x-biomass-user-id", "")))
    except ValueError as exc:
        raise HTTPException(401, "A verified user ID is required.") from exc

    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > MAX_BODY_BYTES:
            raise HTTPException(413, "Prediction request is too large.")
        body.extend(chunk)
    try:
        data = json.loads(body)
    except (ValueError, RecursionError) as exc:
        raise HTTPException(400, "Invalid prediction request.") from exc
    if not isinstance(data, dict):
        raise HTTPException(400, "Invalid prediction request.")
    return user_id, data.get("coordinates")


# Run one prediction worker per deployment. These limits are process-wide.
_lock = Lock()
_starts = deque()
_running = False


@contextmanager
def reserve_prediction(user_id):
    global _running
    with _lock:
        now = time.monotonic()
        while _starts and _starts[0][0] <= now - 60:
            _starts.popleft()
        user_starts = sum(owner == user_id for _, owner in _starts)
        if _running or len(_starts) >= 6 or user_starts >= 2:
            raise HTTPException(429, "Prediction capacity is busy. Try again shortly.",
                                headers={"Retry-After": "60"})
        _starts.append((now, user_id))
        _running = True
    try:
        yield
    finally:
        with _lock:
            _running = False
