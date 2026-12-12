import { Color, SRGBColorSpace } from 'three'

export const coatPalette = Array.from({ length: 16 }, (_, hue) =>
  Array.from({ length: 16 }, (_, tone) => {
    const gray = hue === 15
    const lightness = gray ? tone / 15 : 0.10 + tone * 0.055
    return '#' + new Color().setHSL(hue / 15, gray ? 0 : 0.56, lightness, SRGBColorSpace).getHexString()
  }),
)
