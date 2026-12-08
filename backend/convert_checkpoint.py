"""Convert the trusted BioMassters v2-L model from the linked models.zip to weights."""

import argparse
import importlib
import sys
from pathlib import Path

import torch

from src import models


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkpoint", type=Path, help="Trusted original modelo_best.pth")
    parser.add_argument(
        "--output", type=Path,
        default=Path(__file__).resolve().parent / "models" / "biomassters-efficientnetv2-l-weights.pth",
    )
    args = parser.parse_args()

    sys.modules["models"] = models
    for old, current in {
        "timm.models.efficientnet_blocks": "timm.models._efficientnet_blocks",
        "timm.models.layers.conv2d_same": "timm.layers.conv2d_same",
        "timm.models.layers.norm_act": "timm.layers.norm_act",
    }.items():
        sys.modules[old] = importlib.import_module(current)

    # The original archive contains a pickled model. Only convert a trusted copy.
    model = torch.load(args.checkpoint, map_location="cpu", weights_only=False)
    if not isinstance(model, models.UnetVFLOW) or model.name != "u-tf_efficientnetv2_l_in21k":
        parser.error("Expected the BioMassters EfficientNetV2-L UnetVFLOW checkpoint.")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("xb") as output:
        torch.save(model.state_dict(), output)
    print(f"Saved weights to {args.output}")


if __name__ == "__main__":
    main()
