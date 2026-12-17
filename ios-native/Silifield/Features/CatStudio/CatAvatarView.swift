import SilifieldCore
import SwiftUI

struct CatCoatPalette {
    let base: Color
    let shade: Color
    let light: Color
    let eye: Color
    let nose: Color
    let ear: Color
    let whisker: Color
    let tile: [Color]
}

extension CatCoat {
    var palette: CatCoatPalette {
        switch self {
        case .milk:
            CatCoatPalette(
                base: Color(hex: 0xF0E4D2),
                shade: Color(hex: 0xC9AE8B),
                light: Color(hex: 0xFFFBF2),
                eye: Color(hex: 0xB98A43),
                nose: Color(hex: 0xDDA6A5),
                ear: Color(hex: 0xE9B0AF),
                whisker: Color(hex: 0xA88E74),
                tile: [Color(hex: 0xFBF4E7), Color(hex: 0xEEDFC8)]
            )
        case .blueWhite:
            CatCoatPalette(
                base: Color(hex: 0x8496AD),
                shade: Color(hex: 0x5E6F84),
                light: Color(hex: 0xFBF9F3),
                eye: Color(hex: 0xD4A04D),
                nose: Color(hex: 0xD69DA3),
                ear: Color(hex: 0xE3ACB0),
                whisker: Color(hex: 0x516172),
                tile: [Color(hex: 0xEAF0F5), Color(hex: 0xD8E3EB)]
            )
        case .tuxedo:
            CatCoatPalette(
                base: Color(hex: 0x323136),
                shade: Color(hex: 0x17161A),
                light: Color(hex: 0xFCF7EA),
                eye: Color(hex: 0xE0B04A),
                nose: Color(hex: 0xCF969F),
                ear: Color(hex: 0xD48E96),
                whisker: Color(hex: 0xD9D0C1),
                tile: [Color(hex: 0xECEAE6), Color(hex: 0xDAD5CE)]
            )
        case .calico:
            CatCoatPalette(
                base: Color(hex: 0xF2E5D2),
                shade: Color(hex: 0x746055),
                light: Color(hex: 0xFFFBF3),
                eye: Color(hex: 0x86A455),
                nose: Color(hex: 0xD7A09B),
                ear: Color(hex: 0xE8AEAA),
                whisker: Color(hex: 0x9C8371),
                tile: [Color(hex: 0xF8EDE0), Color(hex: 0xE9D8C5)]
            )
        case .orange:
            CatCoatPalette(
                base: Color(hex: 0xD7A066),
                shade: Color(hex: 0xA56B36),
                light: Color(hex: 0xFBF0DB),
                eye: Color(hex: 0x5A7B3C),
                nose: Color(hex: 0xD6968D),
                ear: Color(hex: 0xE5A2A0),
                whisker: Color(hex: 0x925F35),
                tile: [Color(hex: 0xF8E9D3), Color(hex: 0xEED5B7)]
            )
        case .charcoal:
            CatCoatPalette(
                base: Color(hex: 0x55565F),
                shade: Color(hex: 0x33343A),
                light: Color(hex: 0xE9E6DE),
                eye: Color(hex: 0xABC968),
                nose: Color(hex: 0xC7929B),
                ear: Color(hex: 0xC9939B),
                whisker: Color(hex: 0xCFCBC2),
                tile: [Color(hex: 0xEAEAEC), Color(hex: 0xD7D8DD)]
            )
        }
    }
}

struct CatAvatarView: View {
    let coat: CatCoat

    var body: some View {
        Canvas { context, size in
            let box = min(size.width, size.height)
            guard box > 0 else { return }
            context.translateBy(
                x: (size.width - box) / 2,
                y: (size.height - box) / 2
            )
            context.scaleBy(x: box, y: box)
            CatFaceArt.draw(coat: coat, into: &context)
        }
        .aspectRatio(1, contentMode: .fit)
        .accessibilityHidden(true)
    }
}

struct CatAvatarTile: View {
    let coat: CatCoat
    var size: CGFloat = 48

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: size * 0.32, style: .continuous)
                .fill(
                    LinearGradient(
                        colors: coat.palette.tile,
                        startPoint: .topLeading,
                        endPoint: .bottomTrailing
                    )
                )
            CatAvatarView(coat: coat)
                .padding(size * 0.035)
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

private enum CatFaceArt {
    static func draw(coat: CatCoat, into context: inout GraphicsContext) {
        let palette = coat.palette
        let face = ellipse(centerX: 0.5, centerY: 0.56, width: 0.72, height: 0.64)
        let leftEar = Path { path in
            path.move(to: CGPoint(x: 0.20, y: 0.40))
            path.addLine(to: CGPoint(x: 0.275, y: 0.115))
            path.addLine(to: CGPoint(x: 0.445, y: 0.30))
            path.closeSubpath()
        }
        let rightEar = Path { path in
            path.move(to: CGPoint(x: 0.80, y: 0.40))
            path.addLine(to: CGPoint(x: 0.725, y: 0.115))
            path.addLine(to: CGPoint(x: 0.555, y: 0.30))
            path.closeSubpath()
        }

        let earBase: Color
        let otherEarBase: Color
        switch coat {
        case .calico:
            earBase = Color(hex: 0xCB8A51)
            otherEarBase = Color(hex: 0x4B3D37)
        default:
            earBase = palette.base
            otherEarBase = palette.base
        }

        context.fill(leftEar, with: .color(earBase))
        context.fill(rightEar, with: .color(otherEarBase))
        context.fill(
            Path { path in
                path.move(to: CGPoint(x: 0.265, y: 0.315))
                path.addLine(to: CGPoint(x: 0.295, y: 0.195))
                path.addLine(to: CGPoint(x: 0.365, y: 0.29))
                path.closeSubpath()
            },
            with: .color(palette.ear.opacity(0.72))
        )
        context.fill(
            Path { path in
                path.move(to: CGPoint(x: 0.735, y: 0.315))
                path.addLine(to: CGPoint(x: 0.705, y: 0.195))
                path.addLine(to: CGPoint(x: 0.635, y: 0.29))
                path.closeSubpath()
            },
            with: .color(palette.ear.opacity(0.72))
        )

        context.fill(face, with: .color(palette.base))
        context.drawLayer { layer in
            layer.clip(to: face)
            switch coat {
            case .blueWhite:
                layer.fill(
                    ellipse(centerX: 0.5, centerY: 0.78, width: 0.58, height: 0.39),
                    with: .color(palette.light.opacity(0.95))
                )
            case .tuxedo:
                layer.fill(
                    ellipse(centerX: 0.5, centerY: 0.80, width: 0.60, height: 0.37),
                    with: .color(palette.light)
                )
                let blaze = Path { path in
                    path.move(to: CGPoint(x: 0.5, y: 0.24))
                    path.addQuadCurve(
                        to: CGPoint(x: 0.54, y: 0.41),
                        control: CGPoint(x: 0.545, y: 0.33)
                    )
                    path.addLine(to: CGPoint(x: 0.5, y: 0.465))
                    path.addLine(to: CGPoint(x: 0.46, y: 0.41))
                    path.addQuadCurve(
                        to: CGPoint(x: 0.5, y: 0.24),
                        control: CGPoint(x: 0.455, y: 0.33)
                    )
                    path.closeSubpath()
                }
                layer.fill(blaze, with: .color(palette.light.opacity(0.95)))
            case .calico:
                layer.fill(
                    ellipse(centerX: 0.34, centerY: 0.36, width: 0.38, height: 0.36),
                    with: .color(Color(hex: 0xCE8B52))
                )
                layer.fill(
                    ellipse(centerX: 0.69, centerY: 0.50, width: 0.29, height: 0.32),
                    with: .color(Color(hex: 0x413632))
                )
                layer.fill(
                    ellipse(centerX: 0.5, centerY: 0.80, width: 0.47, height: 0.30),
                    with: .color(palette.light.opacity(0.94))
                )
            case .orange:
                var stripes = Path()
                stripes.move(to: CGPoint(x: 0.5, y: 0.245))
                stripes.addQuadCurve(
                    to: CGPoint(x: 0.5, y: 0.38),
                    control: CGPoint(x: 0.52, y: 0.32)
                )
                stripes.move(to: CGPoint(x: 0.425, y: 0.275))
                stripes.addQuadCurve(
                    to: CGPoint(x: 0.455, y: 0.385),
                    control: CGPoint(x: 0.45, y: 0.33)
                )
                stripes.move(to: CGPoint(x: 0.575, y: 0.275))
                stripes.addQuadCurve(
                    to: CGPoint(x: 0.545, y: 0.385),
                    control: CGPoint(x: 0.55, y: 0.33)
                )
                stripes.move(to: CGPoint(x: 0.25, y: 0.52))
                stripes.addLine(to: CGPoint(x: 0.345, y: 0.545))
                stripes.move(to: CGPoint(x: 0.25, y: 0.585))
                stripes.addLine(to: CGPoint(x: 0.34, y: 0.595))
                stripes.move(to: CGPoint(x: 0.75, y: 0.52))
                stripes.addLine(to: CGPoint(x: 0.655, y: 0.545))
                stripes.move(to: CGPoint(x: 0.75, y: 0.585))
                stripes.addLine(to: CGPoint(x: 0.66, y: 0.595))
                layer.stroke(
                    stripes,
                    with: .color(palette.shade.opacity(0.55)),
                    style: StrokeStyle(lineWidth: 0.024, lineCap: .round)
                )
            default:
                break
            }

            layer.fill(
                ellipse(centerX: 0.5, centerY: 0.685, width: 0.33, height: 0.205),
                with: .color(palette.light.opacity(0.96))
            )
        }

        context.stroke(
            face,
            with: .color(palette.shade.opacity(0.27)),
            lineWidth: 0.006
        )
        context.stroke(
            leftEar,
            with: .color(palette.shade.opacity(0.22)),
            lineWidth: 0.006
        )
        context.stroke(
            rightEar,
            with: .color(palette.shade.opacity(0.22)),
            lineWidth: 0.006
        )

        drawWhiskers(into: &context, palette: palette)

        for centerX in [0.382, 0.618] {
            context.fill(
                ellipse(centerX: centerX, centerY: 0.54, width: 0.176, height: 0.205),
                with: .color(palette.shade)
            )
            context.fill(
                ellipse(centerX: centerX, centerY: 0.54, width: 0.136, height: 0.165),
                with: .color(palette.eye)
            )
            context.fill(
                ellipse(centerX: centerX, centerY: 0.545, width: 0.047, height: 0.126),
                with: .color(Color.black.opacity(0.92))
            )
            context.fill(
                ellipse(centerX: centerX - 0.027, centerY: 0.505, width: 0.032, height: 0.04),
                with: .color(Color.white.opacity(0.88))
            )
        }

        let nose = Path { path in
            path.move(to: CGPoint(x: 0.476, y: 0.635))
            path.addLine(to: CGPoint(x: 0.524, y: 0.635))
            path.addLine(to: CGPoint(x: 0.5, y: 0.664))
            path.closeSubpath()
        }
        context.fill(nose, with: .color(palette.nose))
        var mouth = Path()
        mouth.move(to: CGPoint(x: 0.5, y: 0.663))
        mouth.addQuadCurve(
            to: CGPoint(x: 0.445, y: 0.682),
            control: CGPoint(x: 0.47, y: 0.691)
        )
        mouth.move(to: CGPoint(x: 0.5, y: 0.663))
        mouth.addQuadCurve(
            to: CGPoint(x: 0.555, y: 0.682),
            control: CGPoint(x: 0.53, y: 0.691)
        )
        context.stroke(
            mouth,
            with: .color(palette.shade.opacity(0.55)),
            style: StrokeStyle(lineWidth: 0.008, lineCap: .round)
        )
    }

    private static func drawWhiskers(
        into context: inout GraphicsContext,
        palette: CatCoatPalette
    ) {
        let color = palette.whisker.opacity(0.48)
        var whiskers = Path()
        whiskers.move(to: CGPoint(x: 0.355, y: 0.645))
        whiskers.addQuadCurve(
            to: CGPoint(x: 0.155, y: 0.605),
            control: CGPoint(x: 0.26, y: 0.632)
        )
        whiskers.move(to: CGPoint(x: 0.355, y: 0.69))
        whiskers.addQuadCurve(
            to: CGPoint(x: 0.165, y: 0.71),
            control: CGPoint(x: 0.26, y: 0.69)
        )
        whiskers.move(to: CGPoint(x: 0.645, y: 0.645))
        whiskers.addQuadCurve(
            to: CGPoint(x: 0.845, y: 0.605),
            control: CGPoint(x: 0.74, y: 0.632)
        )
        whiskers.move(to: CGPoint(x: 0.645, y: 0.69))
        whiskers.addQuadCurve(
            to: CGPoint(x: 0.835, y: 0.71),
            control: CGPoint(x: 0.74, y: 0.69)
        )
        context.stroke(
            whiskers,
            with: .color(color),
            style: StrokeStyle(lineWidth: 0.006, lineCap: .round)
        )
    }

    private static func ellipse(
        centerX: CGFloat,
        centerY: CGFloat,
        width: CGFloat,
        height: CGFloat
    ) -> Path {
        Path(
            ellipseIn: CGRect(
                x: centerX - width / 2,
                y: centerY - height / 2,
                width: width,
                height: height
            )
        )
    }
}
