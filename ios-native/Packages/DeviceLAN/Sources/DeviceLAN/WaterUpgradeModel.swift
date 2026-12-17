import Combine
import Foundation

@MainActor
public protocol WaterOTAUploading: AnyObject {
    func transfer(
        credential: DeviceCredential,
        sn: String,
        package: WaterOTAPackage,
        current: WaterLANOTAStatus,
        onProgress: @escaping @MainActor (Int, Int) -> Void
    ) async throws -> WaterOTAReceipt
    func cancel()
}

extension WaterOTAClient: WaterOTAUploading {}

public enum WaterUpgradeStage: Equatable, Sendable {
    case idle
    case confirm
    case uploading
    case checking
    case pending
    case done
    case failed
}

/// Foreground state for one `UIDocumentPicker` upgrade flow. The selected
/// package is validated by the caller (via `WaterOTAPackage`) and kept only in
/// memory. COMMIT success is not reported as an update success: the model waits
/// for the device to report the new build with `confirmed == true`.
@MainActor
public final class WaterUpgradeModel: ObservableObject {
    public let sn: String
    @Published public private(set) var stage: WaterUpgradeStage = .idle
    @Published public private(set) var target: WaterOTAPackage?
    @Published public private(set) var confirmedOffset = 0
    @Published public private(set) var totalSize = 0
    @Published public private(set) var message: String?
    @Published public private(set) var isCancelling = false

    public var isLocked: Bool {
        stage == .uploading || stage == .checking
    }

    public var canSelectPackage: Bool {
        stage == .idle || stage == .failed
    }

    private let credential: DeviceCredential
    private let current: WaterLANOTAStatus
    private let uploader: any WaterOTAUploading
    private let statusClient: any WaterLANRequesting
    private let checkInterval: Duration
    private let checkTimeout: TimeInterval
    private var task: Task<Void, Never>?
    private var generation = 0

    public init(
        credential: DeviceCredential,
        sn: String,
        current: WaterLANOTAStatus,
        uploader: any WaterOTAUploading,
        statusClient: any WaterLANRequesting,
        checkInterval: Duration = .milliseconds(2500),
        checkTimeout: TimeInterval = 90
    ) {
        self.sn = sn
        self.credential = credential
        self.current = current
        self.uploader = uploader
        self.statusClient = statusClient
        self.checkInterval = checkInterval
        self.checkTimeout = checkTimeout
    }

    /// Called after the caller has verified the package signature.
    @discardableResult
    public func select(_ package: WaterOTAPackage) -> Bool {
        guard canSelectPackage else { return false }
        guard current.ready, current.confirmed else {
            fail(.busy)
            return false
        }
        guard package.header.board == current.board else {
            fail(.invalidPackage)
            return false
        }
        guard package.header.build > current.build else {
            fail(.version)
            return false
        }
        target = package
        confirmedOffset = 0
        totalSize = package.header.size
        message = nil
        stage = .confirm
        return true
    }

    public func reportSelectionError(_ error: Error) {
        guard canSelectPackage else { return }
        target = nil
        confirmedOffset = 0
        totalSize = 0
        message = error.localizedDescription
        stage = .failed
    }

    public func resetToIdle() {
        guard canSelectPackage else { return }
        target = nil
        confirmedOffset = 0
        totalSize = 0
        message = nil
        isCancelling = false
        stage = .idle
    }

    public func startTransfer() {
        guard stage == .confirm, let target, task == nil else { return }
        generation &+= 1
        let generation = generation
        stage = .uploading
        isCancelling = false
        message = nil
        task = Task { [weak self] in
            guard let self else { return }
            await self.performTransfer(package: target, generation: generation)
        }
    }

    public func cancelTransfer() {
        guard stage == .uploading, !isCancelling else { return }
        isCancelling = true
        message = "正在取消…"
        uploader.cancel()
    }

    public func requery() {
        guard stage == .pending, let target, task == nil else { return }
        generation &+= 1
        let generation = generation
        stage = .checking
        message = "等待设备重新连接…"
        task = Task { [weak self] in
            guard let self else { return }
            await self.waitForReboot(
                targetBuild: target.header.build,
                generation: generation
            )
            if self.generation == generation {
                self.task = nil
            }
        }
    }

    private func performTransfer(
        package: WaterOTAPackage,
        generation: Int
    ) async {
        do {
            _ = try await uploader.transfer(
                credential: credential,
                sn: sn,
                package: package,
                current: current
            ) { [weak self] offset, total in
                guard let self, self.generation == generation else { return }
                confirmedOffset = offset
                totalSize = total
            }
            guard self.generation == generation else { return }
            stage = .checking
            message = "正在重启，等待设备重新连接…"
            await waitForReboot(
                targetBuild: package.header.build,
                generation: generation
            )
        } catch let error as WaterOTAError {
            guard self.generation == generation else { return }
            finishTransfer(error)
        } catch {
            guard self.generation == generation else { return }
            finishTransfer(.unreachable)
        }
        if self.generation == generation {
            isCancelling = false
            task = nil
        }
    }

    private func finishTransfer(_ error: WaterOTAError) {
        isCancelling = false
        if error == .commitUnknown {
            stage = .pending
            message = error.errorDescription
        } else {
            stage = .failed
            message = error.errorDescription
        }
    }

    private func waitForReboot(targetBuild: Int, generation: Int) async {
        let deadline = Date().addingTimeInterval(checkTimeout)
        var lastSeen: WaterLANOTAStatus?

        while !Task.isCancelled, self.generation == generation {
            do {
                let state = try await statusClient.request(
                    credential: credential,
                    sn: sn,
                    command: .status
                )
                if let ota = state.ota {
                    lastSeen = ota
                    if ota.build == targetBuild, ota.confirmed {
                        stage = .done
                        message = "升级成功，版本 \(targetBuild) 已通过自检。"
                        return
                    }
                    message = ota.build == targetBuild
                        ? "设备自检中…"
                        : "等待设备重新连接…"
                } else {
                    message = "等待设备重新连接…"
                }
            } catch {
                message = "等待设备重新连接…"
            }

            guard self.generation == generation else { return }
            if Date() >= deadline {
                if let lastSeen, lastSeen.confirmed, lastSeen.build == current.build {
                    message = "设备仍在运行版本 \(lastSeen.build)，可能已回退或未完成切换。"
                } else {
                    message = "尚未确认升级结果，请检查设备电源和同一 Wi-Fi 下的连接。"
                }
                stage = .pending
                return
            }
            do {
                try await Task.sleep(for: checkInterval)
            } catch {
                return
            }
        }
    }

    private func fail(_ error: WaterOTAError) {
        target = nil
        confirmedOffset = 0
        totalSize = 0
        message = error.errorDescription
        stage = .failed
    }
}
