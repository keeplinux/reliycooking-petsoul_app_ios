import Foundation
import Metal
import MetalKit
import os
import QuartzCore
import simd
import UIKit

struct PlanetFrameUniforms {
    var projection: simd_float4x4
    var view: simd_float4x4
    var shadowViewProjection: simd_float4x4
    var cameraPosition: SIMD4<Float>
    var sunDirection: SIMD4<Float>
    var sunColor: SIMD4<Float>
    var skyColor: SIMD4<Float>
    var groundColor: SIMD4<Float>
    var shadowInfo: SIMD4<Float>
    var windTime: SIMD4<Float>
}

private struct PlanetObjectUniforms {
    var model: simd_float4x4
}

struct PlanetMaterialUniforms {
    var baseColor: SIMD4<Float>
    var emissive: SIMD4<Float>
    var roughness: Float
    var metallic: Float
    var textureWeight: Float
    var sheen: Float
    var turfWeight: Float
    var normalScale: Float
}

private struct PlanetGPUPrimitive {
    let vertexBuffer: MTLBuffer
    let indexBuffer: MTLBuffer
    let oceanBuffer: MTLBuffer
    let indexCount: Int
    let material: PlanetMaterial
}

private struct PlanetGPUScene {
    let primitives: [PlanetGPUPrimitive]
    let draws: [GLBDraw]
    let grass: PlanetGPUGrass?
    let zeroOceanBuffer: MTLBuffer
    let triangleCount: Int
    let vertexCount: Int
}

private struct PlanetGPUGrass {
    let vertexBuffer: MTLBuffer
    let indexBuffer: MTLBuffer
    let indexCount: Int
    let instanceBuffer: MTLBuffer
    let instanceCount: Int
    let triangleCount: Int
}

private enum PlanetRendererError: LocalizedError {
    case missingAssetDirectory
    case missingMetalLibrary
    case missingShaderFunction(String)
    case missingTexture
    case missingShadowTexture
    case failedToCreatePipeline

    var errorDescription: String? {
        switch self {
        case .missingAssetDirectory:
            "找不到星球资产目录"
        case .missingMetalLibrary:
            "找不到 Metal 默认着色器库"
        case let .missingShaderFunction(name):
            "找不到 Metal 着色器 \(name)"
        case .missingTexture:
            "找不到星球材质纹理"
        case .missingShadowTexture:
            "无法创建阴影贴图"
        case .failedToCreatePipeline:
            "无法创建 Metal 渲染管线"
        }
    }
}

@MainActor
final class PlanetRenderer {
    private enum OpeningView {
        static let fieldOfView = Float(38.3) * .pi / 180
        static let planeDirection = simd_normalize(SIMD3<Float>(0, 5.6, 5.6))
        static let distance: Float = 5.751596427215171
        static let dolly = SIMD3<Float>(-0.007200167525482137, -0.46863165296382325, -1.857261353515662)
        static let offset: Float = 0.3893194693772899
        static let maximumDistance: Float = 79.2 * (3 / 2.4)
        static let rotation = simd_quatf(
            ix: -0.4031076127700203,
            iy: -0.022001758452270148,
            iz: 0.032969171531877665,
            r: 0.9142938307132846
        )
    }

    private let device: MTLDevice
    private let commandQueue: MTLCommandQueue
    private let pipeline: MTLRenderPipelineState
    private let shadowPipeline: MTLRenderPipelineState
    private let grassShadowPipeline: MTLRenderPipelineState
    private let grassPipeline: MTLRenderPipelineState
    private let depthState: MTLDepthStencilState
    private let sampler: MTLSamplerState
    private let shadowSampler: MTLSamplerState
    private let shadowTexture: MTLTexture
    private let feltTexture: MTLTexture
    private let turfTexture: MTLTexture
    private let feltNormalTexture: MTLTexture
    private let feltRoughnessTexture: MTLTexture
    private let hasTurfTexture: Bool
    private let assetDirectory: URL
    private let logger = Logger(subsystem: "com.pawlink.silifield.dev", category: "PlanetRenderer")

    private enum SunLight {
        static let eye = SIMD3<Float>(-9, 4, 6)
        static let direction = simd_normalize(eye)
        static let viewProjection: simd_float4x4 = {
            let view = simd_float4x4.lookAt(
                eye: eye,
                target: SIMD3<Float>(0, 0, 0),
                up: SIMD3<Float>(0, 1, 0)
            )
            let projection = orthographicMatrix(
                left: -4, right: 4, bottom: -4, top: 4, near: 0.1, far: 30
            )
            return projection * view
        }()
    }

    private static let shadowMapSize = 2048

    /// The route B app only bundles the WebPlanet copy. Keep the native
    /// renderer loadable from that shared asset directory while the route A
    /// code remains in the tree for reference/tests.
    private static var planetAssetDirectory: URL? {
        if let direct = Bundle.main.url(
            forResource: "planet-preview",
            withExtension: nil
        ) {
            return direct
        }
        return Bundle.main.url(forResource: "WebPlanet", withExtension: nil)?
            .appendingPathComponent("planet-preview", isDirectory: true)
    }

    private var scene: PlanetGPUScene?
    private var isLoading = false
    private var rootOrientation = OpeningView.rotation
    private var zoom: Float = 1
    private var loadError: String?
    private var frameIntervals: [CFTimeInterval] = []
    private var lastFrameTime: CFTimeInterval = 0
    private var lastMetricsLog: CFTimeInterval = 0
    private let animationStartTime = CACurrentMediaTime()

    init(view: MTKView, device: MTLDevice) throws {
        self.device = device
        guard let commandQueue = device.makeCommandQueue() else {
            throw PlanetRendererError.failedToCreatePipeline
        }
        self.commandQueue = commandQueue
        guard let assetDirectory = Self.planetAssetDirectory else {
            throw PlanetRendererError.missingAssetDirectory
        }
        self.assetDirectory = assetDirectory
        guard let library = device.makeDefaultLibrary() else {
            throw PlanetRendererError.missingMetalLibrary
        }
        guard let vertexFunction = library.makeFunction(name: "planetVertex") else {
            throw PlanetRendererError.missingShaderFunction("planetVertex")
        }
        guard let fragmentFunction = library.makeFunction(name: "planetFragment") else {
            throw PlanetRendererError.missingShaderFunction("planetFragment")
        }
        guard let shadowVertexFunction = library.makeFunction(name: "planetShadowVertex") else {
            throw PlanetRendererError.missingShaderFunction("planetShadowVertex")
        }
        guard let grassVertexFunction = library.makeFunction(name: "grassVertex") else {
            throw PlanetRendererError.missingShaderFunction("grassVertex")
        }
        guard let grassShadowVertexFunction = library.makeFunction(name: "grassShadowVertex") else {
            throw PlanetRendererError.missingShaderFunction("grassShadowVertex")
        }
        guard let grassFragmentFunction = library.makeFunction(name: "grassFragment") else {
            throw PlanetRendererError.missingShaderFunction("grassFragment")
        }

        let vertexDescriptor = MTLVertexDescriptor()
        vertexDescriptor.attributes[0].format = .float3
        vertexDescriptor.attributes[0].offset = 0
        vertexDescriptor.attributes[0].bufferIndex = 0
        vertexDescriptor.attributes[1].format = .float3
        vertexDescriptor.attributes[1].offset = 12
        vertexDescriptor.attributes[1].bufferIndex = 0
        vertexDescriptor.attributes[2].format = .float2
        vertexDescriptor.attributes[2].offset = 24
        vertexDescriptor.attributes[2].bufferIndex = 0
        vertexDescriptor.attributes[3].format = .float4
        vertexDescriptor.attributes[3].offset = 32
        vertexDescriptor.attributes[3].bufferIndex = 0
        vertexDescriptor.attributes[4].format = .float3
        vertexDescriptor.attributes[4].offset = 0
        vertexDescriptor.attributes[4].bufferIndex = 4
        vertexDescriptor.layouts[0].stride = 48
        vertexDescriptor.layouts[0].stepFunction = .perVertex
        vertexDescriptor.layouts[0].stepRate = 1
        vertexDescriptor.layouts[4].stride = 12
        vertexDescriptor.layouts[4].stepFunction = .perVertex
        vertexDescriptor.layouts[4].stepRate = 1

        let pipelineDescriptor = MTLRenderPipelineDescriptor()
        pipelineDescriptor.vertexFunction = vertexFunction
        pipelineDescriptor.fragmentFunction = fragmentFunction
        pipelineDescriptor.vertexDescriptor = vertexDescriptor
        pipelineDescriptor.colorAttachments[0]?.pixelFormat = view.colorPixelFormat
        pipelineDescriptor.depthAttachmentPixelFormat = view.depthStencilPixelFormat
        pipelineDescriptor.rasterSampleCount = view.sampleCount
        do {
            pipeline = try device.makeRenderPipelineState(descriptor: pipelineDescriptor)
        } catch {
            throw PlanetRendererError.failedToCreatePipeline
        }

        let shadowPipelineDescriptor = MTLRenderPipelineDescriptor()
        shadowPipelineDescriptor.vertexFunction = shadowVertexFunction
        shadowPipelineDescriptor.vertexDescriptor = vertexDescriptor
        shadowPipelineDescriptor.depthAttachmentPixelFormat = .depth32Float
        shadowPipelineDescriptor.rasterSampleCount = 1
        do {
            shadowPipeline = try device.makeRenderPipelineState(descriptor: shadowPipelineDescriptor)
        } catch {
            throw PlanetRendererError.failedToCreatePipeline
        }

        let grassPipelineDescriptor = MTLRenderPipelineDescriptor()
        grassPipelineDescriptor.vertexFunction = grassVertexFunction
        grassPipelineDescriptor.fragmentFunction = grassFragmentFunction
        grassPipelineDescriptor.vertexDescriptor = vertexDescriptor
        grassPipelineDescriptor.colorAttachments[0]?.pixelFormat = view.colorPixelFormat
        grassPipelineDescriptor.depthAttachmentPixelFormat = view.depthStencilPixelFormat
        grassPipelineDescriptor.rasterSampleCount = view.sampleCount
        do {
            grassPipeline = try device.makeRenderPipelineState(descriptor: grassPipelineDescriptor)
        } catch {
            throw PlanetRendererError.failedToCreatePipeline
        }

        let grassShadowPipelineDescriptor = MTLRenderPipelineDescriptor()
        grassShadowPipelineDescriptor.vertexFunction = grassShadowVertexFunction
        grassShadowPipelineDescriptor.vertexDescriptor = vertexDescriptor
        grassShadowPipelineDescriptor.depthAttachmentPixelFormat = .depth32Float
        grassShadowPipelineDescriptor.rasterSampleCount = 1
        do {
            grassShadowPipeline = try device.makeRenderPipelineState(
                descriptor: grassShadowPipelineDescriptor
            )
        } catch {
            throw PlanetRendererError.failedToCreatePipeline
        }

        let depthDescriptor = MTLDepthStencilDescriptor()
        depthDescriptor.depthCompareFunction = .less
        depthDescriptor.isDepthWriteEnabled = true
        guard let depthState = device.makeDepthStencilState(descriptor: depthDescriptor) else {
            throw PlanetRendererError.failedToCreatePipeline
        }
        self.depthState = depthState

        let samplerDescriptor = MTLSamplerDescriptor()
        samplerDescriptor.minFilter = .linear
        samplerDescriptor.magFilter = .linear
        samplerDescriptor.mipFilter = .linear
        samplerDescriptor.sAddressMode = .repeat
        samplerDescriptor.tAddressMode = .repeat
        samplerDescriptor.maxAnisotropy = 4
        guard let sampler = device.makeSamplerState(descriptor: samplerDescriptor) else {
            throw PlanetRendererError.failedToCreatePipeline
        }
        self.sampler = sampler

        let shadowSamplerDescriptor = MTLSamplerDescriptor()
        shadowSamplerDescriptor.minFilter = .linear
        shadowSamplerDescriptor.magFilter = .linear
        shadowSamplerDescriptor.mipFilter = .notMipmapped
        shadowSamplerDescriptor.sAddressMode = .clampToEdge
        shadowSamplerDescriptor.tAddressMode = .clampToEdge
        guard let shadowSampler = device.makeSamplerState(descriptor: shadowSamplerDescriptor) else {
            throw PlanetRendererError.failedToCreatePipeline
        }
        self.shadowSampler = shadowSampler

        let shadowTextureDescriptor = MTLTextureDescriptor.texture2DDescriptor(
            pixelFormat: .depth32Float,
            width: Self.shadowMapSize,
            height: Self.shadowMapSize,
            mipmapped: false
        )
        shadowTextureDescriptor.usage = [.renderTarget, .shaderRead]
        shadowTextureDescriptor.storageMode = .private
        guard let shadowTexture = device.makeTexture(descriptor: shadowTextureDescriptor) else {
            throw PlanetRendererError.missingShadowTexture
        }
        self.shadowTexture = shadowTexture

        let textureLoader = MTKTextureLoader(device: device)
        let textureOptions: [MTKTextureLoader.Option: Any] = [
            .SRGB: true,
            .generateMipmaps: true,
        ]
        do {
            feltTexture = try textureLoader.newTexture(
                URL: assetDirectory.appendingPathComponent("felt-color.png"),
                options: textureOptions
            )
        } catch {
            throw PlanetRendererError.missingTexture
        }
        if let turf = try? textureLoader.newTexture(
            URL: assetDirectory.appendingPathComponent("home-turf-color-v1.webp"),
            options: textureOptions
        ) {
            turfTexture = turf
            hasTurfTexture = true
        } else {
            turfTexture = feltTexture
            hasTurfTexture = false
        }
        let detailTextureOptions: [MTKTextureLoader.Option: Any] = [
            .SRGB: false,
            .generateMipmaps: true,
        ]
        do {
            feltNormalTexture = try textureLoader.newTexture(
                URL: assetDirectory.appendingPathComponent("felt-normal.png"),
                options: detailTextureOptions
            )
            feltRoughnessTexture = try textureLoader.newTexture(
                URL: assetDirectory.appendingPathComponent("felt-roughness.png"),
                options: detailTextureOptions
            )
        } catch {
            throw PlanetRendererError.missingTexture
        }
    }

    func startLoading() {
        guard !isLoading, scene == nil else { return }
        isLoading = true
        let directory = assetDirectory
        Task { [weak self] in
            let outcome = await Task.detached(priority: .userInitiated) { () -> PlanetSceneLoadOutcome in
                do {
                    return .success(try PlanetSceneLoader.load(assetDirectory: directory))
                } catch {
                    return .failure(error.localizedDescription)
                }
            }.value
            self?.finishLoading(outcome)
        }
    }

    func render(in view: MTKView) {
        guard let scene,
              let drawable = view.currentDrawable,
              let descriptor = view.currentRenderPassDescriptor,
              let commandBuffer = commandQueue.makeCommandBuffer()
        else {
            return
        }
        recordFrameMetrics()
        descriptor.colorAttachments[0].clearColor = MTLClearColor(
            red: 236.0 / 255.0,
            green: 230.0 / 255.0,
            blue: 217.0 / 255.0,
            alpha: 1
        )
        descriptor.depthAttachment.clearDepth = 1

        let size = view.drawableSize
        let aspect = Float(size.width / max(size.height, 1))
        let projection = perspectiveMatrix(
            fovY: OpeningView.fieldOfView,
            aspect: aspect,
            near: 0.03,
            far: 140,
            zoom: zoom
        )
        let camera = cameraView()
        let windStrength: Float = UIAccessibility.isReduceMotionEnabled ? 0 : 0.95
        var frame = PlanetFrameUniforms(
            projection: projection,
            view: camera.view,
            shadowViewProjection: SunLight.viewProjection,
            cameraPosition: SIMD4<Float>(
                camera.position.x,
                camera.position.y,
                camera.position.z,
                1
            ),
            sunDirection: SIMD4<Float>(SunLight.direction, 0),
            sunColor: SIMD4<Float>(1.12, 0.93, 0.68, 1),
            skyColor: SIMD4<Float>(0.36, 0.44, 0.58, 1),
            groundColor: SIMD4<Float>(0.22, 0.23, 0.16, 1),
            shadowInfo: SIMD4<Float>(
                1.0 / Float(Self.shadowMapSize),
                0.0009,
                1,
                0.015
            ),
            windTime: SIMD4<Float>(
                Float(CACurrentMediaTime() - animationStartTime),
                windStrength,
                0,
                0
            )
        )

        let rootMatrix = simd_float4x4(rootOrientation)
        let shadowPassDescriptor = MTLRenderPassDescriptor()
        shadowPassDescriptor.depthAttachment.texture = shadowTexture
        shadowPassDescriptor.depthAttachment.loadAction = .clear
        shadowPassDescriptor.depthAttachment.storeAction = .store
        shadowPassDescriptor.depthAttachment.clearDepth = 1
        if let shadowEncoder = commandBuffer.makeRenderCommandEncoder(descriptor: shadowPassDescriptor) {
            shadowEncoder.setRenderPipelineState(shadowPipeline)
            shadowEncoder.setDepthStencilState(depthState)
            shadowEncoder.setCullMode(.none)
            shadowEncoder.setVertexBytes(&frame, length: MemoryLayout<PlanetFrameUniforms>.stride, index: 1)
            for draw in scene.draws where draw.castsShadow && draw.primitiveIndex < scene.primitives.count {
                let primitive = scene.primitives[draw.primitiveIndex]
                var object = PlanetObjectUniforms(model: rootMatrix * draw.transform)
                shadowEncoder.setVertexBuffer(primitive.vertexBuffer, offset: 0, index: 0)
                shadowEncoder.setVertexBuffer(primitive.oceanBuffer, offset: 0, index: 4)
                shadowEncoder.setVertexBytes(&object, length: MemoryLayout<PlanetObjectUniforms>.stride, index: 2)
                shadowEncoder.drawIndexedPrimitives(
                    type: .triangle,
                    indexCount: primitive.indexCount,
                    indexType: .uint32,
                    indexBuffer: primitive.indexBuffer,
                    indexBufferOffset: 0
                )
            }
            if let grass = scene.grass, grass.instanceCount > 0 {
                shadowEncoder.setRenderPipelineState(grassShadowPipeline)
                shadowEncoder.setVertexBuffer(grass.vertexBuffer, offset: 0, index: 0)
                var grassObject = PlanetObjectUniforms(model: rootMatrix)
                shadowEncoder.setVertexBytes(
                    &grassObject,
                    length: MemoryLayout<PlanetObjectUniforms>.stride,
                    index: 2
                )
                shadowEncoder.setVertexBuffer(grass.instanceBuffer, offset: 0, index: 3)
                shadowEncoder.setVertexBuffer(scene.zeroOceanBuffer, offset: 0, index: 4)
                shadowEncoder.drawIndexedPrimitives(
                    type: .triangle,
                    indexCount: grass.indexCount,
                    indexType: .uint32,
                    indexBuffer: grass.indexBuffer,
                    indexBufferOffset: 0,
                    instanceCount: grass.instanceCount
                )
            }
            shadowEncoder.endEncoding()
        } else {
            frame.shadowInfo.z = 0
        }

        guard let encoder = commandBuffer.makeRenderCommandEncoder(descriptor: descriptor) else {
            return
        }
        encoder.setRenderPipelineState(pipeline)
        encoder.setDepthStencilState(depthState)
        encoder.setCullMode(.none)
        encoder.setVertexBytes(&frame, length: MemoryLayout<PlanetFrameUniforms>.stride, index: 1)
        encoder.setFragmentBytes(&frame, length: MemoryLayout<PlanetFrameUniforms>.stride, index: 0)
        encoder.setFragmentTexture(feltTexture, index: 0)
        encoder.setFragmentTexture(turfTexture, index: 1)
        encoder.setFragmentTexture(shadowTexture, index: 2)
        encoder.setFragmentTexture(feltNormalTexture, index: 3)
        encoder.setFragmentTexture(feltRoughnessTexture, index: 4)
        encoder.setFragmentSamplerState(sampler, index: 0)
        encoder.setFragmentSamplerState(shadowSampler, index: 1)

        for draw in scene.draws where draw.primitiveIndex < scene.primitives.count {
            let primitive = scene.primitives[draw.primitiveIndex]
            var object = PlanetObjectUniforms(model: rootMatrix * draw.transform)
            var material = PlanetMaterialUniforms(
                baseColor: primitive.material.baseColor,
                emissive: primitive.material.emissive,
                roughness: primitive.material.roughness,
                metallic: primitive.material.metallic,
                textureWeight: primitive.material.textureWeight,
                sheen: primitive.material.sheen,
                turfWeight: hasTurfTexture ? primitive.material.turfWeight : 0,
                normalScale: primitive.material.normalScale
            )
            encoder.setVertexBuffer(primitive.vertexBuffer, offset: 0, index: 0)
            encoder.setVertexBuffer(primitive.oceanBuffer, offset: 0, index: 4)
            encoder.setVertexBytes(&object, length: MemoryLayout<PlanetObjectUniforms>.stride, index: 2)
            encoder.setFragmentBytes(&material, length: MemoryLayout<PlanetMaterialUniforms>.stride, index: 1)
            encoder.drawIndexedPrimitives(
                type: .triangle,
                indexCount: primitive.indexCount,
                indexType: .uint32,
                indexBuffer: primitive.indexBuffer,
                indexBufferOffset: 0
            )
        }

        if let grass = scene.grass, grass.instanceCount > 0 {
            encoder.setRenderPipelineState(grassPipeline)
            encoder.setCullMode(.none)
            encoder.setDepthStencilState(depthState)
            encoder.setVertexBytes(&frame, length: MemoryLayout<PlanetFrameUniforms>.stride, index: 1)
            encoder.setVertexBuffer(grass.vertexBuffer, offset: 0, index: 0)
            // Grass is stored in the same planet-local space as regular draws;
            // it needs the current root orientation to stay attached to the world.
            var grassObject = PlanetObjectUniforms(model: rootMatrix)
            encoder.setVertexBytes(
                &grassObject,
                length: MemoryLayout<PlanetObjectUniforms>.stride,
                index: 2
            )
            encoder.setVertexBuffer(grass.instanceBuffer, offset: 0, index: 3)
            encoder.setVertexBuffer(scene.zeroOceanBuffer, offset: 0, index: 4)
            encoder.setFragmentBytes(&frame, length: MemoryLayout<PlanetFrameUniforms>.stride, index: 0)
            encoder.setFragmentTexture(turfTexture, index: 1)
            encoder.setFragmentTexture(shadowTexture, index: 2)
            encoder.setFragmentSamplerState(sampler, index: 0)
            encoder.setFragmentSamplerState(shadowSampler, index: 1)
            encoder.drawIndexedPrimitives(
                type: .triangle,
                indexCount: grass.indexCount,
                indexType: .uint32,
                indexBuffer: grass.indexBuffer,
                indexBufferOffset: 0,
                instanceCount: grass.instanceCount
            )
        }

        encoder.endEncoding()
        commandBuffer.present(drawable)
        commandBuffer.commit()
    }

    func rotate(by translation: CGPoint) {
        let basis = cameraBasis()
        let yaw = simd_quatf(
            angle: Float(translation.x) * 0.0045,
            axis: basis.up
        )
        let pitch = simd_quatf(
            angle: Float(translation.y) * 0.0045,
            axis: basis.right
        )
        rootOrientation = normalized(yaw * pitch * rootOrientation)
    }

    func zoom(by scale: CGFloat) {
        zoom = min(max(zoom * Float(scale), 0.65), 4.0)
    }

    func resetView() {
        rootOrientation = OpeningView.rotation
        zoom = 1
    }

    private func finishLoading(_ outcome: PlanetSceneLoadOutcome) {
        isLoading = false
        switch outcome {
        case let .failure(message):
            loadError = message
            logger.error("Planet load failed: \(message, privacy: .public)")
        case let .success(loaded):
            do {
                let started = Date()
                scene = try makeGPUScene(from: loaded)
                let elapsed = Date().timeIntervalSince(started)
                let count = scene?.draws.count ?? 0
                let grassCount = scene?.grass?.instanceCount ?? 0
                let grassTriangles = scene?.grass?.triangleCount ?? 0
                loadError = nil
                let message = "Planet scene ready: \(loaded.triangleCount) triangles, "
                    + "\(loaded.vertexCount) vertices, \(count) draws, "
                    + "\(grassCount) grass roots, "
                    + "\(grassTriangles) grass triangles, "
                    + "\(loaded.failures.count) skipped, GPU upload \(elapsed)s"
                logger.info("\(message, privacy: .public)")
                print(message)
                for failure in loaded.failures {
                    logger.error("Skipped planet asset: \(failure, privacy: .public)")
                }
            } catch {
                loadError = error.localizedDescription
                logger.error("Planet GPU upload failed: \(error.localizedDescription, privacy: .public)")
            }
        }
    }

    private func makeGPUScene(from loaded: LoadedPlanetScene) throws -> PlanetGPUScene {
        var primitives: [PlanetGPUPrimitive] = []
        var remap: [Int: Int] = [:]
        let maximumVertexCount = loaded.primitives.map { $0.vertices.count / 12 }.max() ?? 0
        let zeroOceanData = [Float](
            repeating: 0,
            count: max(1, maximumVertexCount) * 3
        )
        guard let zeroOceanBuffer = zeroOceanData.withUnsafeBytes({ raw -> MTLBuffer? in
            guard let baseAddress = raw.baseAddress else { return nil }
            return device.makeBuffer(
                bytes: baseAddress,
                length: raw.count,
                options: .storageModeShared
            )
        }) else {
            throw PlanetRendererError.failedToCreatePipeline
        }

        for (index, primitive) in loaded.primitives.enumerated() {
            guard !primitive.vertices.isEmpty, !primitive.indices.isEmpty else { continue }
            guard let vertexBuffer = primitive.vertices.withUnsafeBytes({ raw -> MTLBuffer? in
                guard let baseAddress = raw.baseAddress else { return nil }
                return device.makeBuffer(
                    bytes: baseAddress,
                    length: raw.count,
                    options: .storageModeShared
                )
            }) else {
                continue
            }
            guard let indexBuffer = primitive.indices.withUnsafeBytes({ raw -> MTLBuffer? in
                guard let baseAddress = raw.baseAddress else { return nil }
                return device.makeBuffer(
                    bytes: baseAddress,
                    length: raw.count,
                    options: .storageModeShared
                )
            }) else {
                continue
            }
            let vertexCount = primitive.vertices.count / 12
            let oceanBuffer: MTLBuffer
            if primitive.oceanData.count == vertexCount * 3,
               !primitive.oceanData.isEmpty,
               let oceanDataBuffer = primitive.oceanData.withUnsafeBytes({ raw -> MTLBuffer? in
                   guard let baseAddress = raw.baseAddress else { return nil }
                   return device.makeBuffer(
                       bytes: baseAddress,
                       length: raw.count,
                       options: .storageModeShared
                   )
               })
            {
                oceanBuffer = oceanDataBuffer
            } else {
                oceanBuffer = zeroOceanBuffer
            }
            remap[index] = primitives.count
            primitives.append(
                PlanetGPUPrimitive(
                    vertexBuffer: vertexBuffer,
                    indexBuffer: indexBuffer,
                    oceanBuffer: oceanBuffer,
                    indexCount: primitive.indices.count,
                    material: primitive.material
                )
            )
        }

        let draws = loaded.draws.compactMap { draw -> GLBDraw? in
            guard let index = remap[draw.primitiveIndex] else { return nil }
            return GLBDraw(
                primitiveIndex: index,
                transform: draw.transform,
                castsShadow: draw.castsShadow
            )
        }
        let grass: PlanetGPUGrass?
        if !loaded.grassInstances.isEmpty {
            let bladeGeometry = GrassBuilder.makeBladeGeometry()
            if let vertexBuffer = bladeGeometry.vertices.withUnsafeBytes({ raw -> MTLBuffer? in
                guard let baseAddress = raw.baseAddress else { return nil }
                return device.makeBuffer(
                    bytes: baseAddress,
                    length: raw.count,
                    options: .storageModeShared
                )
            }), let indexBuffer = bladeGeometry.indices.withUnsafeBytes({ raw -> MTLBuffer? in
                guard let baseAddress = raw.baseAddress else { return nil }
                return device.makeBuffer(
                    bytes: baseAddress,
                    length: raw.count,
                    options: .storageModeShared
                )
            }), let instanceBuffer = loaded.grassInstances.withUnsafeBytes({ raw -> MTLBuffer? in
                guard let baseAddress = raw.baseAddress else { return nil }
                return device.makeBuffer(
                    bytes: baseAddress,
                    length: raw.count,
                    options: .storageModeShared
                )
            }) {
                grass = PlanetGPUGrass(
                    vertexBuffer: vertexBuffer,
                    indexBuffer: indexBuffer,
                    indexCount: bladeGeometry.indices.count,
                    instanceBuffer: instanceBuffer,
                    instanceCount: loaded.grassInstances.count,
                    triangleCount: bladeGeometry.indices.count / 3
                        * loaded.grassInstances.count
                )
            } else {
                grass = nil
            }
        } else {
            grass = nil
        }
        return PlanetGPUScene(
            primitives: primitives,
            draws: draws,
            grass: grass,
            zeroOceanBuffer: zeroOceanBuffer,
            triangleCount: loaded.triangleCount,
            vertexCount: loaded.vertexCount
        )
    }

    private func cameraView() -> (view: simd_float4x4, position: SIMD3<Float>) {
        let distance = OpeningView.distance
        let composition = min(
            max(
                (OpeningView.maximumDistance - distance)
                    / (OpeningView.maximumDistance - OpeningView.distance),
                0
            ),
            1
        )
        let position = OpeningView.planeDirection * distance + OpeningView.dolly * composition
        let target = OpeningView.dolly * composition
        let tilt = atan(
            2 * OpeningView.offset * composition * tan(Float.pi / 8)
        )
        let lookAt = simd_float4x4.lookAt(
            eye: position,
            target: target,
            up: SIMD3<Float>(0, 1, 0)
        )
        return (simd_float4x4.planarRotationX(-tilt) * lookAt, position)
    }

    private func cameraBasis() -> (right: SIMD3<Float>, up: SIMD3<Float>) {
        let view = cameraView().view
        let right = simd_normalize(
            SIMD3<Float>(view.columns.0.x, view.columns.1.x, view.columns.2.x)
        )
        let up = simd_normalize(
            SIMD3<Float>(view.columns.0.y, view.columns.1.y, view.columns.2.y)
        )
        return (right, up)
    }

    private func normalized(_ quaternion: simd_quatf) -> simd_quatf {
        let length = simd_length(quaternion.vector)
        guard length > 0 else { return OpeningView.rotation }
        return simd_quatf(vector: quaternion.vector / length)
    }

    private func recordFrameMetrics() {
        let now = CACurrentMediaTime()
        if lastFrameTime > 0 {
            let interval = now - lastFrameTime
            if interval > 0, interval < 0.5 {
                frameIntervals.append(interval)
                if frameIntervals.count > 180 {
                    frameIntervals.removeFirst()
                }
            }
        }
        lastFrameTime = now
        guard now - lastMetricsLog >= 2, frameIntervals.count >= 30 else { return }
        lastMetricsLog = now
        let total = frameIntervals.reduce(0, +)
        let sorted = frameIntervals.sorted()
        let p95Index = min(sorted.count - 1, Int(Double(sorted.count) * 0.95))
        let fps = Double(frameIntervals.count) / total
        let fpsText = String(format: "%.1f", fps)
        let p95Text = String(format: "%.1f", sorted[p95Index] * 1000)
        let message = "planet frames: \(fpsText) fps, p95 \(p95Text) ms, samples \(frameIntervals.count)"
        logger.info("\(message, privacy: .public)")
    }
}

final class PlanetMetalView: MTKView {
    private var planetRenderer: PlanetRenderer?

    override init(frame: CGRect, device: MTLDevice?) {
        let resolvedDevice = device ?? MTLCreateSystemDefaultDevice()
        super.init(frame: frame, device: resolvedDevice)
        guard let resolvedDevice else { return }
        colorPixelFormat = .bgra8Unorm
        depthStencilPixelFormat = .depth32Float
        sampleCount = resolvedDevice.supportsTextureSampleCount(4) ? 4 : 1
        framebufferOnly = true
        preferredFramesPerSecond = 60
        isPaused = false
        enableSetNeedsDisplay = false
        clearColor = MTLClearColor(
            red: 236.0 / 255.0,
            green: 230.0 / 255.0,
            blue: 217.0 / 255.0,
            alpha: 1
        )
        isMultipleTouchEnabled = true

        do {
            let renderer = try PlanetRenderer(view: self, device: resolvedDevice)
            planetRenderer = renderer
            renderer.startLoading()
        } catch {
            print("Planet renderer initialization failed: \(error.localizedDescription)")
        }

        let pan = UIPanGestureRecognizer(target: self, action: #selector(handlePan(_:)))
        addGestureRecognizer(pan)
        let pinch = UIPinchGestureRecognizer(target: self, action: #selector(handlePinch(_:)))
        addGestureRecognizer(pinch)
        let doubleTap = UITapGestureRecognizer(target: self, action: #selector(handleDoubleTap(_:)))
        doubleTap.numberOfTapsRequired = 2
        addGestureRecognizer(doubleTap)
    }

    @available(*, unavailable)
    required init(coder: NSCoder) {
        fatalError("init(coder:) is unavailable")
    }

    override func draw(_ rect: CGRect) {
        planetRenderer?.render(in: self)
    }

    @objc
    private func handlePan(_ gesture: UIPanGestureRecognizer) {
        guard gesture.state == .changed else { return }
        let translation = gesture.translation(in: self)
        gesture.setTranslation(.zero, in: self)
        planetRenderer?.rotate(by: translation)
    }

    @objc
    private func handlePinch(_ gesture: UIPinchGestureRecognizer) {
        guard gesture.state == .changed else { return }
        planetRenderer?.zoom(by: gesture.scale)
        gesture.scale = 1
    }

    @objc
    private func handleDoubleTap(_ gesture: UITapGestureRecognizer) {
        guard gesture.state == .ended else { return }
        planetRenderer?.resetView()
        Haptics.mediumImpact()
    }
}
