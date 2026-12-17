import Combine
import Foundation

@MainActor
public protocol WaterLANPhotoCapturing: AnyObject {
    func capturePhoto(
        credential: DeviceCredential,
        sn: String,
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

    public var isCapturing: Bool { stage == .capturing }

    private let credential: DeviceCredential
    private let requester: any WaterLANPhotoCapturing
    private var task: Task<Void, Never>?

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
        guard task == nil else { return }
        stage = .capturing
        photo = nil
        completedChunks = 0
        totalChunks = 0
        message = nil
        task = Task { [weak self] in
            guard let self else { return }
            do {
                let capture = try await requester.capturePhoto(
                    credential: credential,
                    sn: sn
                ) { [weak self] done, total in
                    guard let self else { return }
                    completedChunks = done
                    totalChunks = total
                }
                photo = capture
                stage = .ready
                message = "已读取监控照片。"
            } catch is CancellationError {
                stage = .failed
                message = "已取消抓拍。"
            } catch let error as WaterLANError {
                stage = .failed
                message = error.errorDescription
            } catch {
                stage = .failed
                message = "无法读取监控照片，请稍后再试。"
            }
            task = nil
        }
    }

    public func cancel() {
        task?.cancel()
    }
}
