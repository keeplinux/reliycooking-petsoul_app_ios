import Combine
import Foundation

@MainActor
public protocol WaterLANPhotoCapturing: AnyObject {
    func listPhotos(
        credential: DeviceCredential,
        sn: String
    ) async throws -> [WaterLANPhotoSummary]

    func fetchPhoto(
        credential: DeviceCredential,
        sn: String,
        id: Int?,
        onProgress: @escaping @MainActor (Int, Int) -> Void
    ) async throws -> WaterLANPhotoCapture
}

extension WaterLANClient: WaterLANPhotoCapturing {}

/// Captures monitoring photos and manages the high-speed 15 FPS 200W live video stream.
@MainActor
public final class WaterPhotoModel: ObservableObject {
    public enum Stage: Equatable, Sendable {
        case idle
        case capturing
        case ready
        case failed
    }

    public let sn: String
    @Published public private(set) var stage: Stage = .idle
    @Published public private(set) var photo: WaterLANPhotoCapture?
    @Published public private(set) var completedChunks = 0
    @Published public private(set) var totalChunks = 0
    @Published public private(set) var message: String?
    @Published public private(set) var photos: [WaterLANPhotoSummary] = []
    @Published public private(set) var isLoadingList = false
    @Published public private(set) var listMessage: String?
    @Published public private(set) var isMonitoring = false
    @Published public private(set) var isRefreshingFrame = false
    @Published public private(set) var lastFrameAt: Date?
    @Published public private(set) var liveFPS: Double = 0
    @Published public var streamPreset: WaterStreamPreset = .fhd

    public var isCapturing: Bool { stage == .capturing }

    private let credential: DeviceCredential
    private let requester: any WaterLANPhotoCapturing
    private let streamer: (any WaterLANStreaming)?
    private var task: Task<Void, Never>?
    private var listTask: Task<Void, Never>?
    private var monitorTask: Task<Void, Never>?

    public init(
        credential: DeviceCredential,
        sn: String,
        requester: any WaterLANPhotoCapturing,
        streamer: (any WaterLANStreaming)? = WaterStreamClient()
    ) {
        self.credential = credential
        self.sn = sn
        self.requester = requester
        self.streamer = streamer
    }

    public func capture() {
        stopLiveMonitoring()
        startFetch(id: nil)
    }

    public func fetch(id: Int) {
        stopLiveMonitoring()
        startFetch(id: id)
    }

    public func switchPreset(_ preset: WaterStreamPreset) {
        guard streamPreset != preset else { return }
        streamPreset = preset
        if isMonitoring {
            stopLiveMonitoring()
            startLiveMonitoring()
        }
    }

    public func startLiveMonitoring() {
        guard !isMonitoring else { return }
        task?.cancel()
        task = nil
        isMonitoring = true
        isRefreshingFrame = true
        liveFPS = 0
        message = nil

        let activePreset = streamPreset
        monitorTask = Task { [weak self] in
            guard let self else { return }
            if let streamer = self.streamer {
                var streamConnected = false
                do {
                    let stream = streamer.startStream(
                        credential: self.credential,
                        sn: self.sn,
                        preset: activePreset
                    )
                    for try await frame in stream {
                        if Task.isCancelled || !self.isMonitoring { break }
                        streamConnected = true
                        self.isRefreshingFrame = false
                        self.photo = WaterLANPhotoCapture(
                            id: Int(frame.sequence),
                            uptime: 0,
                            width: frame.width,
                            height: frame.height,
                            isJPEG: true,
                            data: frame.jpegData
                        )
                        self.liveFPS = frame.fps
                        self.stage = .ready
                        self.lastFrameAt = Date()
                        self.message = nil
                    }
                    if !Task.isCancelled, self.isMonitoring {
                        self.message = streamConnected ? "实时流已断开，点击重新开启" : nil
                    }
                } catch is CancellationError {
                    // Normal stop
                } catch let error as WaterLANError {
                    self.message = error.errorDescription ?? "实时流连接失败"
                    if !streamConnected {
                        // 仅当旧版固件不支持 42833 端口（连接被拒绝/超时）时回退兼容抓拍
                        if error == .unreachable || error == .timedOut {
                            await self.runLegacyPollingLoop()
                        } else if self.photo == nil {
                            self.stage = .failed
                        }
                    }
                } catch {
                    self.message = "实时视频流连接中断。"
                    if !streamConnected {
                        await self.runLegacyPollingLoop()
                    }
                }
            } else {
                await self.runLegacyPollingLoop()
            }

            self.isRefreshingFrame = false
            self.isMonitoring = false
            self.liveFPS = 0
            self.monitorTask = nil
        }
    }

    public func stopLiveMonitoring() {
        isMonitoring = false
        monitorTask?.cancel()
        monitorTask = nil
        isRefreshingFrame = false
        liveFPS = 0
    }

    private func runLegacyPollingLoop() async {
        while !Task.isCancelled, isMonitoring {
            isRefreshingFrame = true
            do {
                let capture = try await requester.fetchPhoto(
                    credential: credential,
                    sn: sn,
                    id: nil
                ) { [weak self] done, total in
                    guard let self else { return }
                    self.completedChunks = done
                    self.totalChunks = total
                }
                if !Task.isCancelled {
                    photo = capture
                    stage = .ready
                    lastFrameAt = Date()
                    message = nil
                }
            } catch is CancellationError {
                break
            } catch let error as WaterLANError {
                message = error.errorDescription
                if photo == nil {
                    stage = .failed
                }
            } catch {
                message = "实时画面读取失败，正在重试…"
            }
            isRefreshingFrame = false
            if Task.isCancelled || !isMonitoring { break }
            try? await Task.sleep(for: .milliseconds(1500))
        }
    }

    private func startFetch(id: Int?) {
        guard task == nil, listTask == nil else { return }
        stage = .capturing
        photo = nil
        completedChunks = 0
        totalChunks = 0
        message = nil
        task = Task { [weak self] in
            guard let self else { return }
            do {
                let capture = try await requester.fetchPhoto(
                    credential: credential,
                    sn: sn,
                    id: id
                ) { [weak self] done, total in
                    guard let self else { return }
                    completedChunks = done
                    totalChunks = total
                }
                photo = capture
                stage = .ready
                lastFrameAt = Date()
                message = id == nil ? "已读取监控照片。" : "已读取所选照片。"
            } catch is CancellationError {
                stage = .failed
                message = id == nil ? "已取消抓拍。" : "已取消读取。"
            } catch let error as WaterLANError {
                stage = .failed
                message = error.errorDescription
            } catch {
                stage = .failed
                message = "无法读取监控照片，请稍后再试。"
            }
            task = nil
            if stage == .ready, id == nil {
                loadPhotoList()
            }
        }
    }

    public func loadPhotoList() {
        guard listTask == nil, task == nil else { return }
        isLoadingList = true
        listMessage = nil
        listTask = Task { [weak self] in
            guard let self else { return }
            do {
                photos = try await requester.listPhotos(
                    credential: credential,
                    sn: sn
                )
            } catch let error as WaterLANError {
                listMessage = error.errorDescription
            } catch {
                listMessage = "无法读取照片清单，请稍后再试。"
            }
            isLoadingList = false
            listTask = nil
        }
    }

    public func cancel() {
        stopLiveMonitoring()
        task?.cancel()
    }
}
