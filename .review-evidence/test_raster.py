"""Exercise actual render_biomass functions without loading model/EE startup."""
import ast
import base64
import json
from pathlib import Path
import cv2
import numpy as np
from rasterio.features import geometry_mask
from rasterio.transform import array_bounds, from_origin
from rasterio.warp import calculate_default_transform, reproject, transform_bounds, transform_geom

root = Path(__file__).resolve().parents[1]
coords = [[[71.526, 30.164], [71.534, 30.163], [71.533, 30.156], [71.527, 30.157], [71.526, 30.164]]]
shape = (100, 100)
affine = from_origin(71.525, 30.165, 0.0001, 0.0001)
bounds = array_bounds(*shape, affine)
grid = ('EPSG:4326', affine, bounds, shape)
y, x = np.mgrid[:100, :100]
raster = (10 + 90*x/100 + 30*np.sin(y/15)**2).astype(np.float32)
raster[40:43, 45:48] = np.nan
inside = geometry_mask([{'type': 'Polygon', 'coordinates': coords}], out_shape=shape, transform=affine, invert=True)
values = raster[inside & np.isfinite(raster)]

for label, source in [('heatmap', root/'.review-evidence/heatmap-app.py'), ('report', root/'backend/app.py')]:
    tree = ast.parse(source.read_text(encoding='utf-8-sig'))
    nodes = [n for n in tree.body if isinstance(n, (ast.FunctionDef, ast.ClassDef)) and n.name in ('render_biomass', 'PredictionUnavailable')]
    scope = dict(globals(), IMAGERY_YEAR=2023)
    exec(compile(ast.Module(body=nodes, type_ignores=[]), str(source), 'exec'), scope)
    render = scope['render_biomass']
    result = render(raster, coords, grid)
    mean, encoded, geo, span = result[:4]
    assert np.isclose(mean, values.mean(dtype=np.float64))
    assert span == {'min': float(values.min()), 'max': float(values.max())}
    image = cv2.imdecode(np.frombuffer(base64.b64decode(encoded), np.uint8), cv2.IMREAD_UNCHANGED)
    assert image.shape[2] == 4 and (image[...,3] == 0).any() and (image[...,3] == 255).any()
    assert all(np.isfinite(list(geo.values()))) and geo['north'] > geo['south'] and geo['east'] > geo['west']
    uniform = render(np.full(shape, 42, np.float32), coords, grid)
    assert uniform[0] == 42 and uniform[3] == {'min':42.0, 'max':42.0}
    try:
        render(np.full(shape, np.nan, np.float32), coords, grid)
        raise AssertionError('Expected empty prediction rejection')
    except scope['PredictionUnavailable']:
        pass
    if label == 'report':
        metrics = result[4]
        assert metrics == dict(imageryYear=2023, medianDensity=float(np.median(values)), validPixels=int(len(values)), parcelPixels=int(inside.sum()))
        fixture = dict(_id='507f1f77bcf86cd799439011', coordinates=[dict(lng=lng,lat=lat) for lng,lat in coords[0][:-1]], area=0.62, biomass=mean, imageUrl='data:image/png;base64,'+encoded, rasterBounds=geo, densityRange=span, reportMetrics=metrics)
        (root/'.review-evidence/fixture.json').write_text(json.dumps(fixture), encoding='utf-8')
    print(f'{label}: PASS parcel mean/range, transparent PNG, WGS84 bounds, uniform map, empty-map rejection' + (', median/year/pixel counts' if label=='report' else ''))
