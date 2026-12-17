import Foundation
import simd

enum GLBLoadError: Error, LocalizedError {
    case invalidContainer
    case missingChunk
    case invalidJSON
    case missingBuffer
    case missingAccessor(Int)
    case unsupportedAccessor(String)
    case unsupportedPrimitive
    case missingPrimitiveAttribute(String)
    case malformedBufferView

    var errorDescription: String? {
        switch self {
        case .invalidContainer:
            "GLB container is invalid"
        case .missingChunk:
            "GLB is missing its JSON or binary chunk"
        case .invalidJSON:
            "GLB JSON is invalid"
        case .missingBuffer:
            "GLB is missing its embedded buffer"
        case let .missingAccessor(index):
            "GLB accessor \(index) is missing"
        case let .unsupportedAccessor(description):
            "Unsupported GLB accessor: \(description)"
        case .unsupportedPrimitive:
            "Unsupported GLB primitive mode"
        case let .missingPrimitiveAttribute(name):
            "GLB primitive is missing \(name)"
        case .malformedBufferView:
            "GLB buffer view is outside the embedded buffer"
        }
    }
}

struct PlanetMaterial: Sendable {
    var name: String?
    var baseColor: SIMD4<Float>
    var roughness: Float
    var metallic: Float
    var emissive: SIMD4<Float>
    var sheen: Float
    var textureWeight: Float
    var turfWeight: Float
    var normalScale: Float
}

struct GLBPrimitive: Sendable {
    var vertices: [Float]
    var indices: [UInt32]
    var material: PlanetMaterial
    var triangleCount: Int
    var oceanData: [Float] = []
}

struct GLBDraw: Sendable {
    var primitiveIndex: Int
    var transform: simd_float4x4
    var castsShadow: Bool = true
}

struct GLBModel: Sendable {
    var primitives: [GLBPrimitive]
    var draws: [GLBDraw]
}

enum GLBLoader {
    private struct Container {
        var json: Data
        var binary: Data
    }

    private struct Document: Decodable {
        struct Scene: Decodable {
            let nodes: [Int]?
        }

        struct Node: Decodable {
            let mesh: Int?
            let children: [Int]?
            let matrix: [Float]?
            let translation: [Float]?
            let rotation: [Float]?
            let scale: [Float]?
        }

        struct Mesh: Decodable {
            let primitives: [Primitive]
        }

        struct Primitive: Decodable {
            let attributes: [String: Int]
            let indices: Int?
            let material: Int?
            let mode: Int?
        }

        struct Material: Decodable {
            struct PBR: Decodable {
                let baseColorFactor: [Float]?
                let metallicFactor: Float?
                let roughnessFactor: Float?
            }

            let name: String?
            let pbrMetallicRoughness: PBR?
            let emissiveFactor: [Float]?
            let doubleSided: Bool?
        }

        struct Accessor: Decodable {
            let bufferView: Int?
            let byteOffset: Int?
            let componentType: Int
            let normalized: Bool?
            let count: Int
            let type: String
        }

        struct BufferView: Decodable {
            let buffer: Int
            let byteOffset: Int?
            let byteLength: Int
            let byteStride: Int?
        }

        let scenes: [Scene]?
        let scene: Int?
        let nodes: [Node]?
        let meshes: [Mesh]?
        let materials: [Material]?
        let accessors: [Accessor]?
        let bufferViews: [BufferView]?
    }

    private struct MeshPrimitiveKey: Hashable {
        let mesh: Int
        let primitive: Int
    }

    static func load(from url: URL) throws -> GLBModel {
        let data = try Data(contentsOf: url)
        let container = try container(from: data)
        let document: Document
        do {
            document = try JSONDecoder().decode(Document.self, from: container.json)
        } catch {
            throw GLBLoadError.invalidJSON
        }

        let accessors = document.accessors ?? []
        let views = document.bufferViews ?? []
        let meshes = document.meshes ?? []
        let nodes = document.nodes ?? []
        let materials = document.materials ?? []

        var primitives: [GLBPrimitive] = []
        var primitiveByMesh: [MeshPrimitiveKey: Int] = [:]
        var draws: [GLBDraw] = []

        func processMesh(_ meshIndex: Int, transform: simd_float4x4) throws {
            guard meshes.indices.contains(meshIndex) else { return }
            for (primitiveIndex, primitive) in meshes[meshIndex].primitives.enumerated() {
                let key = MeshPrimitiveKey(mesh: meshIndex, primitive: primitiveIndex)
                let resolvedIndex: Int
                if let existing = primitiveByMesh[key] {
                    resolvedIndex = existing
                } else {
                    let loaded = try loadPrimitive(
                        primitive,
                        materials: materials,
                        accessors: accessors,
                        views: views,
                        binary: container.binary
                    )
                    resolvedIndex = primitives.count
                    primitives.append(loaded)
                    primitiveByMesh[key] = resolvedIndex
                }
                draws.append(GLBDraw(primitiveIndex: resolvedIndex, transform: transform, castsShadow: true))
            }
        }

        func visit(_ nodeIndex: Int, parent: simd_float4x4) throws {
            guard nodes.indices.contains(nodeIndex) else { return }
            let node = nodes[nodeIndex]
            let world = parent * localMatrix(node)
            if let mesh = node.mesh {
                try processMesh(mesh, transform: world)
            }
            for child in node.children ?? [] {
                try visit(child, parent: world)
            }
        }

        let roots: [Int]
        if let scenes = document.scenes, !scenes.isEmpty {
            let sceneIndex = document.scene ?? 0
            roots = scenes.indices.contains(sceneIndex) ? scenes[sceneIndex].nodes ?? [] : []
        } else {
            roots = [0]
        }
        for root in roots {
            try visit(root, parent: .identity)
        }

        return GLBModel(primitives: primitives, draws: draws)
    }

    private static func loadPrimitive(
        _ primitive: Document.Primitive,
        materials: [Document.Material],
        accessors: [Document.Accessor],
        views: [Document.BufferView],
        binary: Data
    ) throws -> GLBPrimitive {
        guard primitive.mode == nil || primitive.mode == 4 else {
            throw GLBLoadError.unsupportedPrimitive
        }
        guard let positionIndex = primitive.attributes["POSITION"] else {
            throw GLBLoadError.missingPrimitiveAttribute("POSITION")
        }
        let positions = try floatAccessor(
            index: positionIndex,
            components: 3,
            accessors: accessors,
            views: views,
            binary: binary
        )
        let vertexCount = positions.count / 3

        let normals: [Float]
        if let normalIndex = primitive.attributes["NORMAL"] {
            normals = try floatAccessor(
                index: normalIndex,
                components: 3,
                accessors: accessors,
                views: views,
                binary: binary
            )
        } else {
            normals = [Float](repeating: 0, count: vertexCount * 3)
        }

        let uvs: [Float]
        if let uvIndex = primitive.attributes["TEXCOORD_0"] {
            uvs = try floatAccessor(
                index: uvIndex,
                components: 2,
                accessors: accessors,
                views: views,
                binary: binary
            )
        } else {
            uvs = [Float](repeating: 0, count: vertexCount * 2)
        }

        let colors: [Float]
        if let colorIndex = primitive.attributes["COLOR_0"] {
            colors = try colorAccessor(
                index: colorIndex,
                accessors: accessors,
                views: views,
                binary: binary
            )
        } else {
            colors = [Float](repeating: 1, count: vertexCount * 4)
        }

        let indices: [UInt32]
        if let indexAccessor = primitive.indices {
            indices = try indexAccessorData(
                index: indexAccessor,
                accessors: accessors,
                views: views,
                binary: binary
            )
        } else {
            guard vertexCount > 0 else {
                return GLBPrimitive(
                    vertices: [],
                    indices: [],
                    material: PlanetMaterial(
                        name: nil,
                        baseColor: SIMD4<Float>(1, 1, 1, 1),
                        roughness: 0.9,
                        metallic: 0,
                        emissive: .zero,
                        sheen: 0,
                        textureWeight: 0,
                        turfWeight: 0,
                        normalScale: 0
                    ),
                    triangleCount: 0
                )
            }
            indices = (0..<UInt32(vertexCount)).map { $0 }
        }

        let oceanData: [Float]
        if let oceanIndex = primitive.attributes["_OCEANDATA"] {
            oceanData = try floatAccessor(
                index: oceanIndex,
                components: 3,
                accessors: accessors,
                views: views,
                binary: binary
            )
            guard oceanData.count == vertexCount * 3 else {
                throw GLBLoadError.malformedBufferView
            }
        } else {
            oceanData = [Float](repeating: 0, count: vertexCount * 3)
        }

        guard positions.count == vertexCount * 3,
              normals.count == vertexCount * 3,
              uvs.count == vertexCount * 2,
              colors.count == vertexCount * 4
        else {
            throw GLBLoadError.malformedBufferView
        }

        var vertices = [Float]()
        vertices.reserveCapacity(vertexCount * 12)
        for index in 0..<vertexCount {
            vertices.append(positions[index * 3])
            vertices.append(positions[index * 3 + 1])
            vertices.append(positions[index * 3 + 2])
            vertices.append(normals[index * 3])
            vertices.append(normals[index * 3 + 1])
            vertices.append(normals[index * 3 + 2])
            vertices.append(uvs[index * 2])
            vertices.append(uvs[index * 2 + 1])
            vertices.append(colors[index * 4])
            vertices.append(colors[index * 4 + 1])
            vertices.append(colors[index * 4 + 2])
            vertices.append(colors[index * 4 + 3])
        }

        let sourceMaterial = primitive.material.flatMap { materials.indices.contains($0) ? materials[$0] : nil }
        let material = material(from: sourceMaterial)
        return GLBPrimitive(
            vertices: vertices,
            indices: indices,
            material: material,
            triangleCount: indices.count / 3,
            oceanData: oceanData
        )
    }

    private static func material(from source: Document.Material?) -> PlanetMaterial {
        let pbr = source?.pbrMetallicRoughness
        let base = pbr?.baseColorFactor ?? [1, 1, 1, 1]
        let name = source?.name
        let lowercased = name?.lowercased() ?? ""
        let emissive = source?.emissiveFactor ?? [0, 0, 0]
        let noTexture = lowercased.hasPrefix("tree_bark")
            || lowercased.hasPrefix("foliage_tree")
            || lowercased.hasPrefix("bridge_")
            || lowercased.hasPrefix("molten_")
            || lowercased.hasSuffix("_flow")
            || lowercased == "cat_face"
        let sheen: Float = lowercased.contains("foliage")
            ? 0.66
            : lowercased.contains("felt") || lowercased == "planet_surface"
                ? 0.40
                : 0.20
        let normalScale: Float
        if lowercased == "planet_surface" || lowercased == "world_felt" {
            normalScale = 0.28
        } else if lowercased == "basalt_felt" {
            normalScale = 0.36
        } else if lowercased == "polar_felt" {
            normalScale = 0.34
        } else if lowercased == "facility_wood" {
            normalScale = 0.42
        } else {
            normalScale = 0.70
        }
        return PlanetMaterial(
            name: name,
            baseColor: SIMD4<Float>(
                base.count >= 4 ? base[0] : 1,
                base.count >= 4 ? base[1] : 1,
                base.count >= 4 ? base[2] : 1,
                base.count >= 4 ? base[3] : 1
            ),
            roughness: pbr?.roughnessFactor ?? 0.90,
            metallic: pbr?.metallicFactor ?? 0,
            emissive: SIMD4<Float>(
                emissive.count >= 3 ? emissive[0] : 0,
                emissive.count >= 3 ? emissive[1] : 0,
                emissive.count >= 3 ? emissive[2] : 0,
                0
            ),
            sheen: sheen,
            textureWeight: noTexture ? 0 : 1,
            turfWeight: lowercased == "planet_surface" ? 1 : 0,
            normalScale: noTexture ? 0 : normalScale
        )
    }

    private static func localMatrix(_ node: Document.Node) -> simd_float4x4 {
        if let matrix = node.matrix, matrix.count == 16 {
            return simd_float4x4(columns: (
                SIMD4<Float>(matrix[0], matrix[1], matrix[2], matrix[3]),
                SIMD4<Float>(matrix[4], matrix[5], matrix[6], matrix[7]),
                SIMD4<Float>(matrix[8], matrix[9], matrix[10], matrix[11]),
                SIMD4<Float>(matrix[12], matrix[13], matrix[14], matrix[15])
            ))
        }
        let translation = simd_float4x4.values3(node.translation ?? [0, 0, 0])
        let scale = simd_float4x4.values3(node.scale ?? [1, 1, 1])
        return simd_float4x4.translationMatrix(translation)
            * simd_float4x4.rotationMatrix(node.rotation ?? [0, 0, 0, 1])
            * simd_float4x4.scaleMatrix(scale)
    }

    private static func componentCount(_ type: String) throws -> Int {
        switch type {
        case "SCALAR": 1
        case "VEC2": 2
        case "VEC3": 3
        case "VEC4": 4
        default: throw GLBLoadError.unsupportedAccessor(type)
        }
    }

    private static func bytes(for accessor: Document.Accessor) throws -> Int {
        switch accessor.componentType {
        case 5120, 5121: 1
        case 5122, 5123: 2
        case 5125, 5126: 4
        default: throw GLBLoadError.unsupportedAccessor("componentType \(accessor.componentType)")
        }
    }

    private static func accessorBytes(
        index: Int,
        accessors: [Document.Accessor],
        views: [Document.BufferView],
        binary: Data,
        components: Int
    ) throws -> (base: Int, stride: Int, count: Int, accessor: Document.Accessor) {
        guard accessors.indices.contains(index) else {
            throw GLBLoadError.missingAccessor(index)
        }
        let accessor = accessors[index]
        guard let viewIndex = accessor.bufferView,
              views.indices.contains(viewIndex)
        else {
            throw GLBLoadError.malformedBufferView
        }
        guard try componentCount(accessor.type) == components else {
            throw GLBLoadError.unsupportedAccessor(accessor.type)
        }
        let view = views[viewIndex]
        let elementSize = try bytes(for: accessor) * components
        let stride = view.byteStride ?? elementSize
        let base = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0)
        let last = base + max(0, accessor.count - 1) * stride + elementSize
        guard base >= 0, last <= binary.count else {
            throw GLBLoadError.malformedBufferView
        }
        return (base, stride, accessor.count, accessor)
    }

    private static func floatAccessor(
        index: Int,
        components: Int,
        accessors: [Document.Accessor],
        views: [Document.BufferView],
        binary: Data
    ) throws -> [Float] {
        let layout = try accessorBytes(
            index: index,
            accessors: accessors,
            views: views,
            binary: binary,
            components: components
        )
        guard layout.accessor.componentType == 5126 else {
            throw GLBLoadError.unsupportedAccessor("float componentType \(layout.accessor.componentType)")
        }
        var values = [Float]()
        values.reserveCapacity(layout.count * components)
        binary.withUnsafeBytes { raw in
            for index in 0..<layout.count {
                let vertexOffset = layout.base + index * layout.stride
                for component in 0..<components {
                    let value = raw.loadUnaligned(
                        fromByteOffset: vertexOffset + component * 4,
                        as: Float.self
                    )
                    values.append(value)
                }
            }
        }
        return values
    }

    private static func indexAccessorData(
        index: Int,
        accessors: [Document.Accessor],
        views: [Document.BufferView],
        binary: Data
    ) throws -> [UInt32] {
        let layout = try accessorBytes(
            index: index,
            accessors: accessors,
            views: views,
            binary: binary,
            components: 1
        )
        let componentType = layout.accessor.componentType
        guard componentType == 5121 || componentType == 5123 || componentType == 5125 else {
            throw GLBLoadError.unsupportedAccessor("index componentType \(componentType)")
        }
        var indices = [UInt32]()
        indices.reserveCapacity(layout.count)
        binary.withUnsafeBytes { raw in
            for index in 0..<layout.count {
                let offset = layout.base + index * layout.stride
                switch componentType {
                case 5121:
                    indices.append(UInt32(raw.loadUnaligned(fromByteOffset: offset, as: UInt8.self)))
                case 5123:
                    indices.append(UInt32(raw.loadUnaligned(fromByteOffset: offset, as: UInt16.self)))
                default:
                    indices.append(raw.loadUnaligned(fromByteOffset: offset, as: UInt32.self))
                }
            }
        }
        return indices
    }

    private static func colorAccessor(
        index: Int,
        accessors: [Document.Accessor],
        views: [Document.BufferView],
        binary: Data
    ) throws -> [Float] {
        guard accessors.indices.contains(index) else {
            throw GLBLoadError.missingAccessor(index)
        }
        let components = try componentCount(accessors[index].type)
        guard components == 3 || components == 4 else {
            throw GLBLoadError.unsupportedAccessor("color \(accessors[index].type)")
        }
        let layout = try accessorBytes(
            index: index,
            accessors: accessors,
            views: views,
            binary: binary,
            components: components
        )
        let componentType = layout.accessor.componentType
        if componentType == 5126 {
            let values = try floatAccessor(
                index: index,
                components: components,
                accessors: accessors,
                views: views,
                binary: binary
            )
            var colors = [Float]()
            colors.reserveCapacity(layout.count * 4)
            for index in 0..<layout.count {
                colors.append(values[index * components])
                colors.append(values[index * components + 1])
                colors.append(values[index * components + 2])
                colors.append(components == 4 ? values[index * components + 3] : 1)
            }
            return colors
        }
        guard layout.accessor.normalized == true, componentType == 5121 || componentType == 5123 else {
            throw GLBLoadError.unsupportedAccessor("color componentType \(componentType)")
        }
        var colors = [Float]()
        colors.reserveCapacity(layout.count * 4)
        let divisor: Float = componentType == 5121 ? 255 : 65535
        binary.withUnsafeBytes { raw in
            for index in 0..<layout.count {
                let baseOffset = layout.base + index * layout.stride
                let r: Float
                let g: Float
                let b: Float
                let a: Float
                if componentType == 5121 {
                    r = Float(raw.loadUnaligned(fromByteOffset: baseOffset, as: UInt8.self)) / divisor
                    g = Float(raw.loadUnaligned(fromByteOffset: baseOffset + 1, as: UInt8.self)) / divisor
                    b = Float(raw.loadUnaligned(fromByteOffset: baseOffset + 2, as: UInt8.self)) / divisor
                    a = components == 4
                        ? Float(raw.loadUnaligned(fromByteOffset: baseOffset + 3, as: UInt8.self)) / divisor
                        : 1
                } else {
                    r = Float(raw.loadUnaligned(fromByteOffset: baseOffset, as: UInt16.self)) / divisor
                    g = Float(raw.loadUnaligned(fromByteOffset: baseOffset + 2, as: UInt16.self)) / divisor
                    b = Float(raw.loadUnaligned(fromByteOffset: baseOffset + 4, as: UInt16.self)) / divisor
                    a = components == 4
                        ? Float(raw.loadUnaligned(fromByteOffset: baseOffset + 6, as: UInt16.self)) / divisor
                        : 1
                }
                colors.append(r)
                colors.append(g)
                colors.append(b)
                colors.append(a)
            }
        }
        return colors
    }

    private static func container(from data: Data) throws -> Container {
        guard data.count >= 12 else { throw GLBLoadError.invalidContainer }
        let magic = data[data.startIndex..<data.startIndex + 4]
        guard magic == Data([0x67, 0x6C, 0x54, 0x46]) else {
            throw GLBLoadError.invalidContainer
        }
        var offset = 12
        var json: Data?
        var binary: Data?
        while offset + 8 <= data.count {
            guard let chunkLength = data.readUInt32LE(at: offset),
                  let chunkType = data.readUInt32LE(at: offset + 4),
                  offset + 8 + Int(chunkLength) <= data.count
            else {
                throw GLBLoadError.invalidContainer
            }
            let start = offset + 8
            let chunk = data[start..<start + Int(chunkLength)]
            if chunkType == 0x4E4F534A {
                json = Data(chunk)
            } else if chunkType == 0x004E4942 {
                binary = Data(chunk)
            }
            offset = start + Int(chunkLength)
        }
        guard let json, let binary else { throw GLBLoadError.missingChunk }
        return Container(json: json, binary: binary)
    }
}

private extension Data {
    func readUInt32LE(at offset: Int) -> UInt32? {
        guard offset >= 0, offset + 4 <= count else { return nil }
        return withUnsafeBytes { raw in
            UInt32(littleEndian: raw.loadUnaligned(fromByteOffset: offset, as: UInt32.self))
        }
    }
}
