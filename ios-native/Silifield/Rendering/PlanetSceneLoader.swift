import Foundation
import simd

struct LoadedPlanetScene: Sendable {
    var primitives: [GLBPrimitive]
    var draws: [GLBDraw]
    var triangleCount: Int
    var vertexCount: Int
    var failures: [String]
    var grassInstances: [GrassInstanceData]
}

enum PlanetSceneLoadOutcome: Sendable {
    case success(LoadedPlanetScene)
    case failure(String)
}

enum PlanetSceneLoader {
    static func load(assetDirectory: URL) throws -> LoadedPlanetScene {
        let manifest = try PlanetManifest.load(from: assetDirectory.appendingPathComponent("world.json"))
        var primitives: [GLBPrimitive] = []
        var draws: [GLBDraw] = []
        var failures: [String] = []
        var triangleCount = 0
        var vertexCount = 0
        var cache: [String: GLBModel] = [:]
        var worldModel: GLBModel?

        func cachedModel(for spec: PlanetManifest.ModelSpec, required: Bool) throws -> GLBModel? {
            if let model = cache[spec.url] {
                return model
            }
            do {
                let model = try GLBLoader.load(from: assetDirectory.appendingPathComponent(spec.url))
                cache[spec.url] = model
                return model
            } catch {
                if required {
                    throw error
                }
                failures.append("\(spec.url): \(error.localizedDescription)")
                return nil
            }
        }

        func add(
            model: GLBModel,
            placements: [simd_float4x4],
            castsShadow: Bool
        ) {
            let offset = primitives.count
            primitives.append(contentsOf: model.primitives)
            for primitive in model.primitives {
                triangleCount += primitive.triangleCount * placements.count
                vertexCount += primitive.vertices.count / 12 * placements.count
            }
            for placement in placements {
                for draw in model.draws {
                    draws.append(
                        GLBDraw(
                            primitiveIndex: offset + draw.primitiveIndex,
                            transform: placement * draw.transform,
                            castsShadow: castsShadow
                        )
                    )
                }
            }
        }

        for spec in manifest.models where spec.lod == nil || spec.lod == 0 {
            let required = spec.role == "ground"
            guard let model = try cachedModel(for: spec, required: required) else {
                continue
            }
            if spec.id == "world" {
                worldModel = model
            }
            let placements: [simd_float4x4]
            if let instances = spec.instances, !instances.isEmpty {
                placements = instances.map { instance in
                    simd_float4x4.placement(
                        position: instance.position,
                        quaternion: instance.quaternion,
                        scale: instance.scale ?? 1
                    )
                }
            } else if let placement = spec.placement {
                placements = [
                    .placement(
                        position: placement.position,
                        quaternion: placement.quaternion,
                        scale: placement.scale ?? 1
                    ),
                ]
            } else if spec.id == "world" {
                placements = [.identity]
            } else {
                placements = []
            }
            guard !placements.isEmpty else { continue }
            add(
                model: model,
                placements: placements,
                castsShadow: spec.role != "ground" && spec.role != "water"
            )
        }

        if let station = manifest.waterStationModel {
            if let model = try cachedModel(for: station, required: false) {
                let placement = manifest.waterStation.map {
                    simd_float4x4.placement(
                        position: $0.position,
                        quaternion: $0.quaternion,
                        scale: $0.scale ?? 1
                    )
                } ?? .identity
                add(model: model, placements: [placement], castsShadow: true)
            }
        }

        let grassInstances = worldModel.map {
            GrassBuilder.buildInstances(manifest: manifest, worldModel: $0)
        } ?? []

        if let catSpec = manifest.demoCat,
           let catModel = try cachedModel(for: catSpec, required: false),
           let step = manifest.waterStationCat?.steps.first(where: { $0.kind == "walk" }),
           let firstPoint = step.points.first,
           let facing = step.facing,
           firstPoint.count >= 3,
           facing.count >= 3
        {
            let position = simd_float4x4.values3(firstPoint)
            let up = simd_normalize(position)
            let facingVector = simd_float4x4.values3(facing)
            var forward = facingVector - up * simd_dot(facingVector, up)
            if simd_length_squared(forward) < 0.0001 {
                forward = simd_cross(up, SIMD3<Float>(1, 0, 0))
            }
            forward = simd_normalize(forward)
            let right = simd_normalize(simd_cross(up, forward))
            let rotation = simd_float4x4(columns: (
                SIMD4<Float>(right.x, right.y, right.z, 0),
                SIMD4<Float>(up.x, up.y, up.z, 0),
                SIMD4<Float>(forward.x, forward.y, forward.z, 0),
                SIMD4<Float>(0, 0, 0, 1)
            ))
            let scale = manifest.waterStationCat?.scale ?? 1
            let transform = simd_float4x4.translationMatrix(position)
                * rotation
                * simd_float4x4.scaleMatrix(SIMD3<Float>(repeating: scale))
            add(model: catModel, placements: [transform], castsShadow: true)
        }

        return LoadedPlanetScene(
            primitives: primitives,
            draws: draws,
            triangleCount: triangleCount,
            vertexCount: vertexCount,
            failures: failures,
            grassInstances: grassInstances
        )
    }
}
