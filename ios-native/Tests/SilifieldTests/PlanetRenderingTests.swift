import Foundation
import Testing
import simd
@testable import Silifield

@Suite("Planet rendering foundation")
struct PlanetRenderingTests {
    @Test("Perspective projection maps the near and far planes into Metal depth")
    func projectionDepthRange() {
        let projection = perspectiveMatrix(
            fovY: Float.pi / 3,
            aspect: 1,
            near: 0.03,
            far: 140
        )
        let nearClip = projection * SIMD4<Float>(0, 0, -0.03, 1)
        let farClip = projection * SIMD4<Float>(0, 0, -140, 1)
        #expect(nearClip.w > 0)
        #expect(farClip.w > 0)
        #expect(abs(nearClip.z / nearClip.w) < 0.001)
        #expect(abs(farClip.z / farClip.w - 1) < 0.001)
    }

    @Test("Native loader can read the complete planet asset set without skipping")
    func completeSceneLoad() throws {
        let directory = try #require(
            Bundle.main.url(forResource: "WebPlanet", withExtension: nil)?
                .appendingPathComponent("planet-preview", isDirectory: true)
        )
        let scene = try PlanetSceneLoader.load(assetDirectory: directory)
        #expect(scene.failures.isEmpty)
        #expect(scene.draws.count == 478)
        #expect(scene.triangleCount > 1_860_000)
        #expect(scene.primitives.allSatisfy { primitive in
            primitive.vertices.count.isMultiple(of: 12)
                && primitive.indices.count.isMultiple(of: 3)
        })
        #expect(scene.draws.contains { $0.castsShadow })
        #expect(scene.grassInstances.count > 10_000)
        #expect(MemoryLayout<GrassInstanceData>.stride == 80)
        let ocean = try #require(
            scene.primitives.first { $0.material.name == "planet_surface" }
        )
        #expect(ocean.oceanData.count == (ocean.vertices.count / 12) * 3)
        #expect(ocean.oceanData.contains { $0 > 0.05 })
    }

    @Test("Grass blade mesh has the expected instanced geometry")
    func grassBladeGeometry() {
        let mesh = GrassBuilder.makeBladeGeometry()
        #expect(mesh.indices.count == 60)
        #expect(mesh.vertices.count == 28 * 12)
        #expect(mesh.vertices.allSatisfy { $0.isFinite })
    }

    @Test("Shadow orthographic projection covers the configured light box")
    func shadowProjectionDepthRange() {
        let projection = orthographicMatrix(
            left: -4,
            right: 4,
            bottom: -4,
            top: 4,
            near: 0.1,
            far: 30
        )
        let nearClip = projection * SIMD4<Float>(0, 0, -0.1, 1)
        let farClip = projection * SIMD4<Float>(0, 0, -30, 1)
        #expect(abs(nearClip.w - 1) < 0.001)
        #expect(abs(farClip.w - 1) < 0.001)
        #expect(abs(nearClip.z) < 0.001)
        #expect(abs(farClip.z - 1) < 0.001)
    }

    @Test("The wind uniform matches the Metal frame layout")
    func windUniformLayout() {
        #expect(MemoryLayout<PlanetFrameUniforms>.stride == 304)
        #expect(MemoryLayout<PlanetFrameUniforms>.offset(of: \.windTime) == 288)
        #expect(MemoryLayout<PlanetMaterialUniforms>.stride == 64)
        #expect(MemoryLayout<PlanetMaterialUniforms>.offset(of: \.normalScale) == 52)
    }
}
