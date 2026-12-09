"""Pack a neutral grass base-color tile and its image-derived relief for the home scene."""

import argparse
from pathlib import Path

from PIL import Image, ImageChops, ImageFilter, ImageOps


RESOLUTION = 1024
EDGE_WIDTH = 32


def make_periodic(image):
    """Feather the source edges against detail sampled halfway across the same tile."""
    mask = Image.new("L", (RESOLUTION, 1))
    edge = []
    for x in range(RESOLUTION):
        fade = max(0, 1 - min(x, RESOLUTION - 1 - x) / EDGE_WIDTH)
        edge.append(round(255 * fade * fade * (3 - 2 * fade)))
    mask.putdata(edge)
    mask = mask.resize((RESOLUTION, RESOLUTION), Image.Resampling.NEAREST)
    across = Image.composite(ImageChops.offset(image, RESOLUTION // 2, 0), image, mask)
    return Image.composite(ImageChops.offset(across, 0, RESOLUTION // 2), across, mask.transpose(Image.Transpose.TRANSPOSE))


def bake_color_and_relief(source, output):
    source = source.convert("RGB")
    color = make_periodic(ImageOps.fit(source, (RESOLUTION, RESOLUTION), Image.Resampling.LANCZOS))
    # Pad with wrapped samples so the local contrast calculation stays continuous at tile edges.
    border = 20
    wrapped = Image.new("RGB", (RESOLUTION + 2 * border, RESOLUTION + 2 * border))
    for y in range(-1, 2):
        for x in range(-1, 2):
            wrapped.paste(color, (border + x * RESOLUTION, border + y * RESOLUTION))
    luminance = wrapped.convert("L")
    local = luminance.filter(ImageFilter.GaussianBlur(radius=6))
    fibres = ImageChops.subtract(luminance, local, scale=1, offset=128)
    height = fibres.point(lambda x: max(0, min(255, 128 + (x - 128) * 3)))
    roughness = fibres.point(lambda x: max(148, min(228, 205 - (x - 128))))
    cavity = fibres.point(lambda x: max(124, min(255, 229 + (x - 128) * 2)))
    detail = Image.merge("RGB", (height, roughness, cavity)).crop((border, border, border + RESOLUTION, border + RESOLUTION))
    output.mkdir(parents=True, exist_ok=True)
    color.save(output / "home-turf-color-v1.webp", quality=94, method=6)
    detail.save(output / "home-turf-relief-v1.webp", lossless=True, method=6)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    args = parser.parse_args()
    with Image.open(args.source) as source:
        bake_color_and_relief(source, Path(__file__).resolve().parents[1] / "public" / "planet-preview")
