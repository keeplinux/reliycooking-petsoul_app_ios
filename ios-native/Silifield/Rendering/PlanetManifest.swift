import Foundation
import simd

struct PlanetManifest: Decodable, Sendable {
    struct Placement: Decodable, Sendable {
        let position: [Float]
        let quaternion: [Float]
        let scale: Float?
    }

    struct Instance: Decodable, Sendable {
        let id: String?
        let region: String?
        let position: [Float]
        let quaternion: [Float]
        let scale: Float?
    }

    struct ModelSpec: Decodable, Sendable {
        let id: String
        let role: String
        let url: String
        let lod: Int?
        let triangles: Int?
        let placement: Placement?
        let instances: [Instance]?
    }

    struct Light: Decodable, Sendable {
        let position: [Float]
    }

    struct CatActivity: Decodable, Sendable {
        struct Step: Decodable, Sendable {
            let kind: String?
            let points: [[Float]]
            let facing: [Float]?
        }

        let scale: Float?
        let steps: [Step]
    }

    let version: String
    let light: Light?
    let models: [ModelSpec]
    let demoCat: ModelSpec?
    let waterStationCat: CatActivity?
    let waterStation: Placement?
    let waterStationModel: ModelSpec?

    static func load(from url: URL) throws -> PlanetManifest {
        try JSONDecoder().decode(PlanetManifest.self, from: Data(contentsOf: url))
    }
}

extension simd_float4x4 {
    static let identity = simd_float4x4(diagonal: SIMD4<Float>(1, 1, 1, 1))

    static func placement(
        position: [Float],
        quaternion: [Float],
        scale: Float
    ) -> simd_float4x4 {
        let p = values3(position)
        let s = SIMD3<Float>(repeating: scale)
        return translationMatrix(p) * rotationMatrix(quaternion) * scaleMatrix(s)
    }

    static func translationMatrix(_ translation: SIMD3<Float>) -> simd_float4x4 {
        simd_float4x4(columns: (
            SIMD4<Float>(1, 0, 0, 0),
            SIMD4<Float>(0, 1, 0, 0),
            SIMD4<Float>(0, 0, 1, 0),
            SIMD4<Float>(translation.x, translation.y, translation.z, 1)
        ))
    }

    static func scaleMatrix(_ scale: SIMD3<Float>) -> simd_float4x4 {
        simd_float4x4(diagonal: SIMD4<Float>(scale.x, scale.y, scale.z, 1))
    }

    static func rotationMatrix(_ quaternion: [Float]) -> simd_float4x4 {
        guard quaternion.count == 4 else { return .identity }
        let raw = simd_quatf(
            ix: quaternion[0],
            iy: quaternion[1],
            iz: quaternion[2],
            r: quaternion[3]
        )
        let lengthSquared = simd_length_squared(raw.vector)
        let normalized = lengthSquared > 0
            ? simd_quatf(vector: raw.vector / sqrt(lengthSquared))
            : simd_quatf(ix: 0, iy: 0, iz: 0, r: 1)
        return simd_float4x4(normalized)
    }

    static func planarRotationX(_ angle: Float) -> simd_float4x4 {
        let c = cos(angle)
        let s = sin(angle)
        return simd_float4x4(columns: (
            SIMD4<Float>(1, 0, 0, 0),
            SIMD4<Float>(0, c, s, 0),
            SIMD4<Float>(0, -s, c, 0),
            SIMD4<Float>(0, 0, 0, 1)
        ))
    }

    static func values3(_ values: [Float]) -> SIMD3<Float> {
        guard values.count >= 3 else { return .zero }
        return SIMD3<Float>(values[0], values[1], values[2])
    }

    /// Column-major lookAt view matrix used by the native camera.
    static func lookAt(eye: SIMD3<Float>, target: SIMD3<Float>, up: SIMD3<Float>) -> simd_float4x4 {
        let forward = simd_normalize(target - eye)
        let right = simd_normalize(simd_cross(forward, up))
        let cameraUp = simd_cross(right, forward)
        return simd_float4x4(columns: (
            SIMD4<Float>(right.x, cameraUp.x, -forward.x, 0),
            SIMD4<Float>(right.y, cameraUp.y, -forward.y, 0),
            SIMD4<Float>(right.z, cameraUp.z, -forward.z, 0),
            SIMD4<Float>(-simd_dot(right, eye), -simd_dot(cameraUp, eye), simd_dot(forward, eye), 1)
        ))
    }
}

func perspectiveMatrix(
    fovY: Float,
    aspect: Float,
    near: Float,
    far: Float,
    zoom: Float = 1
) -> simd_float4x4 {
    let yScale = zoom / tan(fovY / 2)
    let xScale = yScale / max(aspect, 0.001)
    let zScale = far / (near - far)
    let zTranslate = far * near / (near - far)
    return simd_float4x4(columns: (
        SIMD4<Float>(xScale, 0, 0, 0),
        SIMD4<Float>(0, yScale, 0, 0),
        SIMD4<Float>(0, 0, zScale, -1),
        SIMD4<Float>(0, 0, zTranslate, 0)
    ))
}

func orthographicMatrix(
    left: Float,
    right: Float,
    bottom: Float,
    top: Float,
    near: Float,
    far: Float
) -> simd_float4x4 {
    let width = right - left
    let height = top - bottom
    let depth = near - far
    return simd_float4x4(columns: (
        SIMD4<Float>(2 / width, 0, 0, 0),
        SIMD4<Float>(0, 2 / height, 0, 0),
        SIMD4<Float>(0, 0, 1 / depth, 0),
        SIMD4<Float>(
            -(right + left) / width,
            -(top + bottom) / height,
            near / depth,
            1
        )
    ))
}
