import SwiftUI

/// Development placeholder for the native scene. The shipped implementation
/// is replaced by a MetalKit renderer; no WebView or web runtime is involved.
struct PlanetSceneView: View {
    var body: some View {
        ZStack {
            LinearGradient(
                colors: [
                    Color(hex: 0x07150F),
                    Color(hex: 0x13382B),
                    Color(hex: 0x07130F),
                ],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            )

            Circle()
                .fill(
                    RadialGradient(
                        colors: [
                            Color(hex: 0x91B58A),
                            Color(hex: 0x3F6750),
                            Color(hex: 0x10271C),
                        ],
                        center: UnitPoint(x: 0.28, y: 0.22),
                        startRadius: 10,
                        endRadius: 230
                    )
                )
                .frame(width: 430, height: 430)
                .overlay {
                    Circle()
                        .strokeBorder(Color.white.opacity(0.12), lineWidth: 1)
                }
                .shadow(color: .black.opacity(0.45), radius: 40, x: 0, y: 30)
                .offset(y: -10)

            Circle()
                .fill(Color.white.opacity(0.03))
                .frame(width: 560, height: 560)
                .blur(radius: 1)
        }
        .accessibilityElement()
        .accessibilityLabel("猫咪星球")
    }
}
