import Foundation
import Testing
@testable import DeviceLAN

@Suite("Water upgrade model")
@MainActor
struct WaterUpgradeModelTests {
    private let token = Data(repeating: 0xAB, count: 32)
    private let sn = "WATER-0001"

    private var credential: DeviceCredential {
        DeviceCredential(ip: "192.168.1.20", token: token)!
    }

    private func package() throws -> WaterOTAPackage {
        let fixture = try makeWaterOTAImage()
        return try WaterOTAPackage(
            bytes: fixture.bytes,
            publicKey: fixture.key.publicKey.x963Representation
        )
    }

    private func ota(
        board: String = WaterOTAPackage.supportedBoard,
        build: Int = 1,
        ready: Bool = true,
        confirmed: Bool = true
    ) -> WaterLANOTAStatus {
        WaterLANOTAStatus(
            board: board,
            build: build,
            ready: ready,
            confirmed: confirmed
        )
    }

    private func state(ota: WaterLANOTAStatus?) -> WaterLANState {
        WaterLANState(
            uptime: 42,
            tankLow: false,
            dirtyFull: false,
            alarm: false,
            pump: false,
            flow: false,
            draining: false,
            drainOpen: false,
            ota: ota
        )
    }

    private func model(
        uploader: any WaterOTAUploading,
        status: FakeUpgradeStatusRequester,
        current: WaterLANOTAStatus? = nil,
        checkInterval: Duration = .milliseconds(5),
        checkTimeout: TimeInterval = 1
    ) -> WaterUpgradeModel {
        WaterUpgradeModel(
            credential: credential,
            sn: sn,
            current: current ?? ota(),
            uploader: uploader,
            statusClient: status,
            checkInterval: checkInterval,
            checkTimeout: checkTimeout
        )
    }

    @Test("Only a newer build for the same ready board can be selected")
    func selection() throws {
        let uploader = FakeWaterOTAUploader(result: .success(
            WaterOTAReceipt(build: 2, imageSize: 5000)
        ))
        let current = model(uploader: uploader, status: FakeUpgradeStatusRequester())
        let package = try package()

        #expect(current.select(package))
        #expect(current.stage == .confirm)
        #expect(current.totalSize == 5000)

        let wrongBoard = model(
            uploader: uploader,
            status: FakeUpgradeStatusRequester(),
            current: ota(board: "other-board")
        )
        #expect(!wrongBoard.select(package))
        #expect(wrongBoard.stage == .failed)

        let oldBuild = model(uploader: uploader, status: FakeUpgradeStatusRequester())
        let oldFixture = try makeWaterOTAImage(buildText: "1")
        let sameBuildPackage = try WaterOTAPackage(
            bytes: oldFixture.bytes,
            publicKey: oldFixture.key.publicKey.x963Representation
        )
        #expect(!oldBuild.select(sameBuildPackage))
        #expect(oldBuild.stage == .failed)

        let notReady = model(
            uploader: uploader,
            status: FakeUpgradeStatusRequester(),
            current: ota(ready: false)
        )
        #expect(!notReady.select(package))
        #expect(notReady.stage == .failed)
        #expect(uploader.calls == 0)
    }

    @Test("A committed transfer waits until the device reports the new build as confirmed")
    func waitsForConfirmedBuild() async throws {
        let uploader = FakeWaterOTAUploader(result: .success(
            WaterOTAReceipt(build: 2, imageSize: 5000)
        ))
        uploader.progress = [0, 4096, 5000]
        let status = FakeUpgradeStatusRequester()
        status.responses = [
            .success(state(ota: ota(build: 1))),
            .success(state(ota: ota(build: 2, confirmed: false))),
            .success(state(ota: ota(build: 2, confirmed: true))),
        ]
        let model = model(uploader: uploader, status: status)
        #expect(model.select(try package()))

        model.startTransfer()
        #expect(await waitUntil { model.stage == .done })
        #expect(model.confirmedOffset == 5000)
        #expect(model.message?.contains("升级成功") == true)
        #expect(uploader.calls == 1)
        #expect(status.calls >= 3)
        #expect(!model.isLocked)
    }

    @Test("A device that never confirms lands in pending and can be re-queried")
    func pendingAndRequery() async throws {
        let uploader = FakeWaterOTAUploader(result: .success(
            WaterOTAReceipt(build: 2, imageSize: 5000)
        ))
        let status = FakeUpgradeStatusRequester()
        status.responses = [.success(state(ota: ota(build: 1)))]
        let model = model(
            uploader: uploader,
            status: status,
            checkInterval: .milliseconds(3),
            checkTimeout: 0.05
        )
        #expect(model.select(try package()))
        model.startTransfer()
        #expect(await waitUntil { model.stage == .pending })
        #expect(model.message?.contains("可能已回退") == true)

        status.responses = [.success(state(ota: ota(build: 2, confirmed: true)))]
        model.requery()
        #expect(model.stage == .checking)
        #expect(await waitUntil { model.stage == .done })
        #expect(model.message?.contains("升级成功") == true)
    }

    @Test("Commit-unknown and cancellation use distinct terminal states")
    func terminalErrors() async throws {
        let unknownUploader = FakeWaterOTAUploader(result: .failure(.commitUnknown))
        let unknown = model(uploader: unknownUploader, status: FakeUpgradeStatusRequester())
        #expect(unknown.select(try package()))
        unknown.startTransfer()
        #expect(await waitUntil { unknown.stage == .pending })
        #expect(unknown.message == WaterOTAError.commitUnknown.errorDescription)

        let blocking = BlockingWaterOTAUploader()
        let cancelled = model(uploader: blocking, status: FakeUpgradeStatusRequester())
        #expect(cancelled.select(try package()))
        cancelled.startTransfer()
        #expect(await waitUntil { cancelled.stage == .uploading })
        cancelled.cancelTransfer()
        #expect(await waitUntil { cancelled.stage == .failed })
        #expect(cancelled.message == WaterOTAError.cancelled.errorDescription)
        #expect(blocking.cancelCount == 1)
        #expect(!cancelled.isCancelling)
    }

    private func waitUntil(
        timeout: TimeInterval = 1.5,
        _ condition: @MainActor () -> Bool
    ) async -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if condition() { return true }
            try? await Task.sleep(for: .milliseconds(5))
        }
        return condition()
    }
}

@MainActor
private final class FakeWaterOTAUploader: WaterOTAUploading {
    var result: Result<WaterOTAReceipt, WaterOTAError>
    var progress: [Int] = []
    private(set) var calls = 0
    private(set) var cancelCount = 0

    init(result: Result<WaterOTAReceipt, WaterOTAError>) {
        self.result = result
    }

    func transfer(
        credential: DeviceCredential,
        sn: String,
        package: WaterOTAPackage,
        current: WaterLANOTAStatus,
        onProgress: @escaping @MainActor (Int, Int) -> Void
    ) async throws -> WaterOTAReceipt {
        calls += 1
        for offset in progress {
            onProgress(offset, package.image.count)
        }
        return try result.get()
    }

    func cancel() {
        cancelCount += 1
    }
}

@MainActor
private final class BlockingWaterOTAUploader: WaterOTAUploading {
    private var continuation: CheckedContinuation<WaterOTAReceipt, Error>?
    private var wasCancelled = false
    private(set) var cancelCount = 0

    func transfer(
        credential: DeviceCredential,
        sn: String,
        package: WaterOTAPackage,
        current: WaterLANOTAStatus,
        onProgress: @escaping @MainActor (Int, Int) -> Void
    ) async throws -> WaterOTAReceipt {
        onProgress(0, package.image.count)
        if wasCancelled { throw WaterOTAError.cancelled }
        return try await withCheckedThrowingContinuation { continuation in
            if wasCancelled {
                continuation.resume(throwing: WaterOTAError.cancelled)
            } else {
                self.continuation = continuation
            }
        }
    }

    func cancel() {
        cancelCount += 1
        wasCancelled = true
        if let continuation {
            self.continuation = nil
            continuation.resume(throwing: WaterOTAError.cancelled)
        }
    }
}

@MainActor
private final class FakeUpgradeStatusRequester: WaterLANRequesting {
    var responses: [Result<WaterLANState, WaterLANError>] = []
    private(set) var calls = 0

    func request(
        credential: DeviceCredential,
        sn: String,
        command: WaterLANCommand
    ) async throws -> WaterLANState {
        calls += 1
        guard !responses.isEmpty else { throw WaterLANError.unreachable }
        return try responses.removeFirst().get()
    }
}
