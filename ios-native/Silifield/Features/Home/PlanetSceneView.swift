import SwiftUI

/// The home planet surface. Rendering is fully native (MetalKit/Metal); this
/// wrapper only bridges the MTKView into SwiftUI.
struct PlanetSceneView: View {
    var body: some View {
        PlanetMetalRepresentable()
            .accessibilityElement()
            .accessibilityLabel("猫咪星球")
            .accessibilityHint("拖动旋转，双指缩放，双击复位")
            .accessibilityIdentifier("planet.scene")
    }
}

private struct PlanetMetalRepresentable: UIViewRepresentable {
    func makeUIView(context: Context) -> PlanetMetalView {
        PlanetMetalView(frame: .zero, device: nil)
    }

    func updateUIView(_ uiView: PlanetMetalView, context: Context) {}
}
