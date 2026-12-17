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

/// Captures one fresh monitoring photo. This model never sends the photo to
/// another service; decoding for display happens in the app.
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

    public var isCapturing: Bool { stage == .capturing }

    private let credential: DeviceCredential
    private let requester: any WaterLANPhotoCapturing
    private var task: Task<Void, Never>?
    private var listTask: Task<Void, Never>?

    public init(
        credential: DeviceCredential,
        sn: String,
        requester: any WaterLANPhotoCapturing
    ) {
        self.credential = credential
        self.sn = sn
        self.requester = requester
    }

    public func capture() {
        startFetch(id: nil)
    }

    public func fetch(id: Int) {
        startFetch(id: id)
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
        task?.cancel()
    }
}
