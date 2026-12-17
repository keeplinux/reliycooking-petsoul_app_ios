import Foundation
import simd

struct GrassInstanceData: Sendable {
    var transform: simd_float4x4
    var color: SIMD4<Float>
}

enum GrassBuilder {
    struct BladeGeometry: Sendable {
        var vertices: [Float]
        var indices: [UInt32]
    }

    private struct Blade {
        let angle: Float
        let length: Float
        let rootX: Float
        let rootZ: Float
    }

    private struct Random {
        private var state: UInt64

        init(seed: UInt64) {
            state = seed
        }

        mutating func next() -> Float {
            state = state &* 6_364_136_223_846_793_005 &+ 1_442_695_040_888_963_407
            return Float((state >> 40) & 0xFF_FFFF) / Float(0xFF_FFFF)
        }
    }

    private static let patchRadius: Float = 1.34
    private static let rootSpacing: Float = 0.0042
    private static let stationClearRadius: Float = 0.11
    private static let blades: [Blade] = [
        Blade(angle: -0.47, length: 0.85, rootX: -0.33, rootZ: 0.19),
        Blade(angle: -0.16, length: 1.08, rootX: 0.02, rootZ: -0.28),
        Blade(angle: 0.26, length: 0.78, rootX: 0.35, rootZ: 0.16),
        Blade(angle: 0.59, length: 0.95, rootX: -0.19, rootZ: -0.39),
    ]
    private static let shape: [(x: Float, y: Float, z: Float, u: Float, v: Float)] = [
        (-0.116, 0, 0, 0, 0),
        (0.116, 0, 0, 1, 0),
        (-0.138, 0.27, 0.26, 0, 0.39),
        (0.138, 0.27, 0.26, 1, 0.39),
        (-0.079, 0.40, 0.73, 0, 0.73),
        (0.079, 0.40, 0.73, 1, 0.73),
        (0, 0.45, 1.30, 0.5, 1),
    ]
    private static let localIndices: [UInt32] = [
        0, 1, 2, 1, 3, 2,
        2, 3, 4, 3, 5, 4,
        4, 5, 6,
    ]

    static func makeBladeGeometry() -> BladeGeometry {
        var positions: [SIMD3<Float>] = []
        var uvs: [SIMD2<Float>] = []
        var indices: [UInt32] = []
        positions.reserveCapacity(blades.count * shape.count)
        uvs.reserveCapacity(blades.count * shape.count)
        indices.reserveCapacity(blades.count * localIndices.count)

        for blade in blades {
            let start = UInt32(positions.count)
            let right = cos(blade.angle)
            let forward = sin(blade.angle)
            for point in shape {
                positions.append(
                    SIMD3<Float>(
                        blade.rootX + (right * point.x + forward * point.z) * blade.length,
                        point.y * blade.length,
                        blade.rootZ + (-forward * point.x + right * point.z) * blade.length
                    )
                )
                uvs.append(SIMD2<Float>(point.u, point.v))
            }
            for index in localIndices {
                indices.append(start + index)
            }
        }

        var normals = [SIMD3<Float>](repeating: .zero, count: positions.count)
        for index in stride(from: 0, to: indices.count, by: 3) {
            let a = positions[Int(indices[index])]
            let b = positions[Int(indices[index + 1])]
            let c = positions[Int(indices[index + 2])]
            let faceNormal = simd_cross(b - a, c - a)
            normals[Int(indices[index])] += faceNormal
            normals[Int(indices[index + 1])] += faceNormal
            normals[Int(indices[index + 2])] += faceNormal
        }

        var vertices = [Float]()
        vertices.reserveCapacity(positions.count * 12)
        for index in positions.indices {
            let normal = simd_length_squared(normals[index]) > 0
                ? simd_normalize(normals[index])
                : SIMD3<Float>(0, 1, 0)
            let p = positions[index]
            let uv = uvs[index]
            vertices.append(contentsOf: [
                p.x, p.y, p.z,
                normal.x, normal.y, normal.z,
                uv.x, uv.y,
                1, 1, 1, 1,
            ])
        }
        return BladeGeometry(vertices: vertices, indices: indices)
    }

    static func buildInstances(
        manifest: PlanetManifest,
        worldModel: GLBModel
    ) -> [GrassInstanceData] {
        guard let station = manifest.waterStation else { return [] }
        let center = simd_float4x4.values3(station.position)
        let up = SIMD3<Float>(0, 1, 0)
        var patchRight = simd_cross(up, center)
        if simd_length_squared(patchRight) < 0.0001 {
            patchRight = SIMD3<Float>(1, 0, 0)
        }
        patchRight = simd_normalize(patchRight)
        let patchForward = simd_normalize(simd_cross(center, patchRight))
        let fieldDirection = simd_normalize(patchRight * 0.80 + patchForward * 0.57)
        let darkTone = linearColor(0x344B1B)
        let lightTone = linearColor(0x8D9440)

        var random = Random(seed: 91_321)
        var occupied = Set<Int64>()
        var instances: [GrassInstanceData] = []
        instances.reserveCapacity(40_000)

        for draw in worldModel.draws {
            guard draw.primitiveIndex < worldModel.primitives.count else { continue }
            let primitive = worldModel.primitives[draw.primitiveIndex]
            guard let materialName = primitive.material.name,
                  materialName == "planet_surface" || materialName == "world_felt"
            else {
                continue
            }
            let vertices = primitive.vertices
            let indices = primitive.indices
            guard !vertices.isEmpty, indices.count >= 3 else { continue }

            func position(_ vertexIndex: UInt32) -> SIMD3<Float> {
                let base = Int(vertexIndex) * 12
                let local = SIMD4<Float>(
                    vertices[base],
                    vertices[base + 1],
                    vertices[base + 2],
                    1
                )
                let world = draw.transform * local
                return SIMD3<Float>(world.x, world.y, world.z)
            }

            func color(_ vertexIndex: UInt32) -> SIMD3<Float> {
                let base = Int(vertexIndex) * 12 + 8
                return SIMD3<Float>(vertices[base], vertices[base + 1], vertices[base + 2])
            }

            for triangleStart in stride(from: 0, to: indices.count, by: 3) {
                let ia = indices[triangleStart]
                let ib = indices[triangleStart + 1]
                let ic = indices[triangleStart + 2]
                let a = position(ia)
                let b = position(ib)
                let c = position(ic)
                let area = simd_length(simd_cross(b - a, c - a)) * 0.5
                guard area > 0.0000001 else { continue }
                let centroid = (a + b + c) / 3
                let centroidDistance = simd_length(centroid - center)
                guard centroidDistance <= patchRadius + 0.12 else { continue }

                let mask = (grassMask(color(ia)) + grassMask(color(ib)) + grassMask(color(ic))) / 3
                guard mask > 0.05 else { continue }
                let density: Float
                if centroidDistance < 0.75 {
                    density = 8_000
                } else {
                    density = 3_500
                }
                let samples = Int(area * density * mask + random.next())
                guard samples > 0 else { continue }

                for _ in 0..<samples {
                    let u = sqrt(random.next())
                    let v = random.next()
                    let point = a * (1 - u) + b * (u * (1 - v)) + c * (u * v)
                    let distanceFromStation = simd_distance(point, center)
                    guard distanceFromStation <= patchRadius,
                          distanceFromStation >= stationClearRadius
                    else {
                        continue
                    }

                    let cellX = Int(floor(point.x / rootSpacing)) + 4096
                    let cellY = Int(floor(point.y / rootSpacing)) + 4096
                    let cellZ = Int(floor(point.z / rootSpacing)) + 4096
                    let key = Int64(cellX & 0x1F_FFFF)
                        | (Int64(cellY & 0x1F_FFFF) << 21)
                        | (Int64(cellZ & 0x1F_FFFF) << 42)
                    guard occupied.insert(key).inserted else { continue }

                    let radial = simd_normalize(point)
                    var direction = fieldDirection - radial * simd_dot(fieldDirection, radial)
                    if simd_length_squared(direction) < 0.01 {
                        direction = patchRight - radial * simd_dot(patchRight, radial)
                    }
                    direction = simd_normalize(direction)
                    let side = simd_cross(radial, direction)
                    let basis = simd_float4x4(columns: (
                        SIMD4<Float>(side.x, side.y, side.z, 0),
                        SIMD4<Float>(radial.x, radial.y, radial.z, 0),
                        SIMD4<Float>(direction.x, direction.y, direction.z, 0),
                        SIMD4<Float>(0, 0, 0, 1)
                    ))

                    let length = 0.008 + pow(random.next(), 1.10) * 0.011
                    let scale = SIMD3<Float>(
                        length * (0.70 + random.next() * 0.30),
                        length,
                        length
                    )
                    let yaw = (random.next() - 0.5) * 1.5 + sin(point.x * 16 - point.z * 19) * 0.26
                    let yawRotation = simd_float4x4(
                        simd_quatf(angle: yaw, axis: SIMD3<Float>(0, 1, 0))
                    )
                    let transform = simd_float4x4.translationMatrix(point)
                        * basis
                        * yawRotation
                        * simd_float4x4.scaleMatrix(scale)

                    let variation = min(
                        max(
                            random.next() * 0.66
                                + 0.12 * sin(point.x * 31 + point.z * 23)
                                + 0.16,
                            0
                        ),
                        1
                    )
                    let tone = darkTone + (lightTone - darkTone) * variation
                    instances.append(
                        GrassInstanceData(
                            transform: transform,
                            color: SIMD4<Float>(tone.x, tone.y, tone.z, 1)
                        )
                    )
                }
            }
        }
        return instances
    }

    private static func grassMask(_ color: SIMD3<Float>) -> Float {
        smoothstep(0.035, 0.085, color.y - color.x)
            * smoothstep(0.08, 0.22, color.y - color.z)
    }

    private static func smoothstep(_ edge0: Float, _ edge1: Float, _ value: Float) -> Float {
        let t = min(max((value - edge0) / (edge1 - edge0), 0), 1)
        return t * t * (3 - 2 * t)
    }

    private static func linearColor(_ hex: UInt32) -> SIMD3<Float> {
        func channel(_ shift: UInt32) -> Float {
            let value = Float((hex >> shift) & 0xFF) / 255
            if value <= 0.04045 {
                return value / 12.92
            }
            return pow((value + 0.055) / 1.055, 2.4)
        }
        return SIMD3<Float>(channel(16), channel(8), channel(0))
    }
}
