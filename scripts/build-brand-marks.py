"""Extract the approved logo silhouettes and build the Web and iOS assets."""
from pathlib import Path

from PIL import Image, ImageFilter, ImageOps

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / '素材'
PUBLIC = ROOT / 'public' / 'brand'
IOS = ROOT / 'ios' / 'App' / 'App' / 'Assets.xcassets'
CREAM = (250, 247, 240)
INK = (50, 31, 20)


def extract(filename, golden):
    source = ImageOps.exif_transpose(Image.open(SOURCE / filename)).convert('RGB')
    luminance = source.convert('L')
    if not golden:
        luminance = ImageOps.invert(luminance)
    # Discard the photographed stock and JPEG speckles while keeping antialiased edges.
    alpha = luminance.point(lambda value: max(0, min(255, round((value - 33) * 255 / 120))))
    mark = source.convert('RGBA') if golden else Image.new('RGBA', source.size, INK)
    mark.putalpha(alpha)
    bounds = alpha.getbbox()
    if bounds is None:
        raise ValueError(f'Cannot detect logo in {filename}')
    return mark.crop(bounds)


def square(mark, size, width, background):
    canvas = Image.new('RGBA', (size, size), background)
    normalized = ImageOps.contain(mark, (width, size), Image.Resampling.LANCZOS)
    canvas.alpha_composite(normalized, ((size - normalized.width) // 2, (size - normalized.height) // 2))
    return canvas.convert('RGB')


def main():
    gold = extract('硅宠logo1.jpeg', golden=True)
    ink = extract('硅宠logo2.jpeg', golden=False)
    PUBLIC.mkdir(exist_ok=True)
    for name, mark in [('gold', gold), ('ink', ink)]:
        ImageOps.contain(mark, (512, 512), Image.Resampling.LANCZOS).save(PUBLIC / f'{name}.png', optimize=True)
    # A wider silhouette survives the browser's 16px favicon downsample.
    favicon = Image.new('L', (64, 64))
    silhouette = ImageOps.contain(gold.getchannel('A'), (51, 51), Image.Resampling.LANCZOS)
    favicon.paste(silhouette, ((64 - silhouette.width) // 2, (64 - silhouette.height) // 2))
    tile = Image.new('RGB', (64, 64), (15, 12, 10))
    tile.paste((242, 205, 134), (0, 0, 64, 64), favicon.filter(ImageFilter.MaxFilter(3)))
    tile.save(PUBLIC / 'icon.png', optimize=True)
    square(gold, 1024, 742, (15, 12, 10)).save(IOS / 'AppIcon.appiconset' / 'AppIcon-512@2x.png', optimize=True)
    for filename, size in [('splash-2732x2732-2.png', 911), ('splash-2732x2732-1.png', 1822), ('splash-2732x2732.png', 2733)]:
        square(ink, size, round(size * .29), CREAM).save(IOS / 'Splash.imageset' / filename, optimize=True)


if __name__ == '__main__':
    main()
