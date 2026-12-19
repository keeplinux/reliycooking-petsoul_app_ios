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
    case downloading
    case upToDate
    case confirm
    case uploading
    case checking
    case pending
    case done
    case failed
}

/// Foreground state for cloud or `UIDocumentPicker` OTA upgrade flow.
/// COMMIT success is never reported as update success: the model waits for
/// the device to reboot and report the new build with `confirmed == true`.
@MainActor
public final class WaterUpgradeModel: ObservableObject {
    public let sn: String
    public let previousBuild: Int
    @Published public private(set) var stage: WaterUpgradeStage = .idle
    @Published public private(set) var target: WaterOTAPackage?
    @Published public private(set) var confirmedOffset = 0
    @Published public private(set) var totalSize = 0
    @Published public private(set) var downloadReceived = 0
    @Published public private(set) var downloadTotal = 0
    @Published public private(set) var transferBytesPerSec: Double = 0
    @Published public private(set) var checkingElapsedSec = 0
    @Published public private(set) var confirmedBuild: Int?
    @Published public private(set) var message: String?
    @Published public private(set) var isCancelling = false
    @Published public private(set) var isCheckingCloud = false
    @Published public private(set) var cloudReleaseNotes: String?
    @Published public private(set) var cloudReleaseBuild: Int?

    public var isLocked: Bool {
        stage == .downloading || stage == .uploading || stage == .checking || isCheckingCloud
    }

    public var canSelectPackage: Bool {
        (stage == .idle || stage == .failed || stage == .upToDate) && !isCheckingCloud
    }

    private let credential: DeviceCredential
    private let current: WaterLANOTAStatus
    private let uploader: any WaterOTAUploading
    private let statusClient: any WaterLANRequesting
    private let cloudSync: (any WaterCloudSyncing)?
    private let checkInterval: Duration
    private let checkTimeout: TimeInterval
    private var task: Task<Void, Never>?
    private var generation = 0
    private var transferStart: Date?

    public init(
        credential: DeviceCredential,
        sn: String,
        current: WaterLANOTAStatus,
        uploader: any WaterOTAUploading,
        statusClient: any WaterLANRequesting,
        cloudSync: (any WaterCloudSyncing)? = nil,
        checkInterval: Duration = .milliseconds(2000),
        checkTimeout: TimeInterval = 90
    ) {
        self.sn = sn
        self.previousBuild = current.build
        self.credential = credential
        self.current = current
        self.uploader = uploader
        self.statusClient = statusClient
        self.cloudSync = cloudSync
        self.checkInterval = checkInterval
        self.checkTimeout = checkTimeout
    }

    /// Called after the caller has verified the package signature.
    @discardableResult
    public func select(_ package: WaterOTAPackage) -> Bool {
        guard canSelectPackage || stage == .downloading else { return false }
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
        guard canSelectPackage || stage == .downloading else { return }
        target = nil
        confirmedOffset = 0
        totalSize = 0
        downloadReceived = 0
        downloadTotal = 0
        message = error.localizedDescription
        stage = .failed
    }

    public func resetToIdle() {
        guard canSelectPackage else { return }
        target = nil
        confirmedOffset = 0
        totalSize = 0
        downloadReceived = 0
        downloadTotal = 0
        transferBytesPerSec = 0
        checkingElapsedSec = 0
        confirmedBuild = nil
        message = nil
        cloudReleaseNotes = nil
        cloudReleaseBuild = nil
        isCancelling = false
        stage = .idle
    }

    public func checkAndDownloadCloudRelease() {
        guard canSelectPackage, let cloudSync else { return }
        isCheckingCloud = true
        downloadReceived = 0
        downloadTotal = 0
        cloudReleaseBuild = nil
        cloudReleaseNotes = nil
        message = "正在查询阿里云最新固件…"
        stage = .downloading
        Task { [weak self] in
            guard let self else { return }
            defer { self.isCheckingCloud = false }
            do {
                let release = try await cloudSync.fetchLatestOTA(
                    sn: self.sn,
                    board: self.current.board,
                    credential: self.credential
                )
                self.cloudReleaseBuild = release.build
                self.cloudReleaseNotes = release.notes
                guard release.build > self.current.build else {
                    self.message = "当前设备已是最新版本（构建 \(self.current.build)），无需升级。"
                    self.stage = .upToDate
                    return
                }
                self.downloadTotal = release.size
                self.message = "正在从阿里云下载构建 \(release.build) 签名固件…"
                let bytes = try await cloudSync.downloadOTA(
                    sn: self.sn,
                    board: release.board,
                    build: release.build,
                    credential: self.credential
                ) { [weak self] received, total in
                    Task { @MainActor [weak self] in
                        guard let self, self.stage == .downloading else { return }
                        self.downloadReceived = received
                        if total > 0 {
                            self.downloadTotal = total
                        }
                    }
                }
                self.message = "正在本机验证 P-256 签名与 SHA-256 校验和…"
                let publicKey = try WaterOTAPublicKey.bundled()
                let package = try WaterOTAPackage(bytes: bytes, publicKey: publicKey)
                _ = self.select(package)
            } catch {
                self.reportSelectionError(error)
            }
        }
    }

    public func startTransfer() {
        guard stage == .confirm, let target, task == nil else { return }
        generation &+= 1
        let generation = generation
        stage = .uploading
        isCancelling = false
        confirmedOffset = 0
        totalSize = target.header.size
        transferBytesPerSec = 0
        transferStart = Date()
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
        checkingElapsedSec = 0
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
                if let start = transferStart {
                    let elapsed = max(Date().timeIntervalSince(start), 0.1)
                    transferBytesPerSec = Double(offset) / elapsed
                }
            }
            guard self.generation == generation else { return }
            stage = .checking
            checkingElapsedSec = 0
            message = "固件已写入新分区，设备正在重启并切换分区…"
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
        let started = Date()
        let deadline = started.addingTimeInterval(checkTimeout)
        var lastSeen: WaterLANOTAStatus?

        let ticker = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(1))
                await MainActor.run { [weak self] in
                    guard let self, self.generation == generation, self.stage == .checking else { return }
                    self.checkingElapsedSec = max(1, Int(Date().timeIntervalSince(started)))
                }
            }
        }
        defer { ticker.cancel() }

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
                        confirmedBuild = targetBuild
                        stage = .done
                        message = "升级成功！固件已从构建 \(previousBuild) 升级至构建 \(targetBuild)，并通过开机自检。"
                        return
                    }
                    message = ota.build == targetBuild
                        ? "设备已启动新固件（构建 \(targetBuild)），正在自检防回滚…"
                        : "设备正在重启切换分区，等待重新连接…"
                } else {
                    message = "设备正在重启，等待重新连接…"
                }
            } catch {
                message = "设备重启中，等待 Wi-Fi 重连…"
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
