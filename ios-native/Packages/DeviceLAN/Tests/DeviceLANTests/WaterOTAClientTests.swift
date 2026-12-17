import CryptoKit
import DeviceProtocol
import Foundation
import Testing
@testable import DeviceLAN

@Suite("Water OTA transfer")
@MainActor
struct WaterOTAClientTests {
    private let token = Data(repeating: 0xAB, count: 32)
    private let sn = "WATER-0001"
    private let challenge = "00112233445566778899aabbccddeeff"

    private var credential: DeviceCredential {
        DeviceCredential(ip: "192.168.1.20", token: token)!
    }

    private func makePackage(
        size: Int = 5000
    ) throws -> (WaterOTAImageFixture, WaterOTAPackage) {
        let image = Data((0..<size).map { UInt8($0 % 251) })
        let fixture = try makeWaterOTAImage(image: image)
        let package = try WaterOTAPackage(
            bytes: fixture.bytes,
            publicKey: fixture.key.publicKey.x963Representation
        )
        return (fixture, package)
    }

    private func currentStatus(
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

    @Test("Transfer sends manifest, 4096-byte chunks, COMMIT and reports progress")
    func successfulTransfer() async throws {
        let (_, package) = try makePackage()
        let channel = FakeWaterOTAChannel(
            token: token,
            sn: sn,
            challenge: challenge,
            imageSize: package.image.count
        )
        let factory = FakeWaterOTAChannelFactory(channel: channel)
        let client = WaterOTAClient(factory: factory)
        var progress: [Int] = []

        let receipt = try await client.transfer(
            credential: credential,
            sn: sn,
            package: package,
            current: currentStatus()
        ) { done, total in
            #expect(total == package.image.count)
            progress.append(done)
        }

        #expect(receipt == WaterOTAReceipt(build: 2, imageSize: 5000))
        #expect(progress == [0, 4096, 5000])
        #expect(channel.manifest == package.manifest)
        #expect(channel.imageReceived == package.image)
        #expect(channel.chunkLengths == [4096, 904])
        #expect(channel.sentCommit)
        #expect(channel.closed)
        #expect(factory.makeCount == 1)
        #expect(factory.lastHost == "192.168.1.20")
        #expect(factory.lastPort == 42832)
        #expect(factory.lastTimeout == 30)
    }

    @Test("A device refusal maps to its typed OTA error and closes the channel")
    func manifestRefusal() async throws {
        let (_, package) = try makePackage()
        let channel = FakeWaterOTAChannel(
            token: token,
            sn: sn,
            challenge: challenge,
            imageSize: package.image.count,
            deviceErrors: [0: "BUSY"]
        )
        let client = WaterOTAClient(factory: FakeWaterOTAChannelFactory(channel: channel))
        await expectOTAError(.busy) {
            _ = try await client.transfer(
                credential: credential,
                sn: sn,
                package: package,
                current: currentStatus()
            ) { _, _ in }
        }
        #expect(channel.closed)
        #expect(channel.imageReceived.isEmpty)
    }

    @Test("A mismatched acknowledged offset is rejected")
    func wrongOffset() async throws {
        let (_, package) = try makePackage()
        let channel = FakeWaterOTAChannel(
            token: token,
            sn: sn,
            challenge: challenge,
            imageSize: package.image.count,
            wrongOffsets: [1]
        )
        let client = WaterOTAClient(factory: FakeWaterOTAChannelFactory(channel: channel))
        await expectOTAError(.invalidResponse) {
            _ = try await client.transfer(
                credential: credential,
                sn: sn,
                package: package,
                current: currentStatus()
            ) { _, _ in }
        }
        #expect(channel.closed)
    }

    @Test("A dropped connection after COMMIT is reported as unknown, not failed")
    func droppedAfterCommit() async throws {
        let (_, package) = try makePackage()
        let channel = FakeWaterOTAChannel(
            token: token,
            sn: sn,
            challenge: challenge,
            imageSize: package.image.count,
            dropAfterCommit: true
        )
        let client = WaterOTAClient(factory: FakeWaterOTAChannelFactory(channel: channel))
        await expectOTAError(.commitUnknown) {
            _ = try await client.transfer(
                credential: credential,
                sn: sn,
                package: package,
                current: currentStatus()
            ) { _, _ in }
        }
        #expect(channel.sentCommit)
        #expect(channel.closed)
    }

    @Test("A VERIFY refusal after COMMIT is surfaced as VERIFY")
    func verifyAfterCommit() async throws {
        let (_, package) = try makePackage()
        let channel = FakeWaterOTAChannel(
            token: token,
            sn: sn,
            challenge: challenge,
            imageSize: package.image.count,
            deviceErrors: [3: "VERIFY"]
        )
        let client = WaterOTAClient(factory: FakeWaterOTAChannelFactory(channel: channel))
        await expectOTAError(.verify) {
            _ = try await client.transfer(
                credential: credential,
                sn: sn,
                package: package,
                current: currentStatus()
            ) { _, _ in }
        }
    }

    @Test("Stale builds, wrong boards and invalid challenges never send a frame")
    func localPreconditions() async throws {
        let (_, package) = try makePackage()
        let channel = FakeWaterOTAChannel(
            token: token,
            sn: sn,
            challenge: challenge,
            imageSize: package.image.count
        )
        let factory = FakeWaterOTAChannelFactory(channel: channel)
        let client = WaterOTAClient(factory: factory)

        await expectOTAError(.version) {
            _ = try await client.transfer(
                credential: credential,
                sn: sn,
                package: package,
                current: currentStatus(build: 2)
            ) { _, _ in }
        }
        await expectOTAError(.invalidPackage) {
            _ = try await client.transfer(
                credential: credential,
                sn: sn,
                package: package,
                current: currentStatus(board: "other-board")
            ) { _, _ in }
        }
        await expectOTAError(.busy) {
            _ = try await client.transfer(
                credential: credential,
                sn: sn,
                package: package,
                current: currentStatus(ready: false)
            ) { _, _ in }
        }
        #expect(factory.makeCount == 0)
        #expect(!channel.sentCommit)

        let invalidChallengeChannel = FakeWaterOTAChannel(
            token: token,
            sn: sn,
            challenge: String(repeating: "A", count: 32),
            imageSize: package.image.count
        )
        let invalidChallengeClient = WaterOTAClient(
            factory: FakeWaterOTAChannelFactory(channel: invalidChallengeChannel)
        )
        await expectOTAError(.invalidResponse) {
            _ = try await invalidChallengeClient.transfer(
                credential: credential,
                sn: sn,
                package: package,
                current: currentStatus()
            ) { _, _ in }
        }
        #expect(!invalidChallengeChannel.sentCommit)
    }

    @Test("Cancelling during a receipt read stops before COMMIT")
    func cancellation() async throws {
        let (_, package) = try makePackage()
        let channel = FakeWaterOTAChannel(
            token: token,
            sn: sn,
            challenge: challenge,
            imageSize: package.image.count
        )
        channel.readDelay = .milliseconds(150)
        let client = WaterOTAClient(factory: FakeWaterOTAChannelFactory(channel: channel))
        let task = Task {
            try await client.transfer(
                credential: credential,
                sn: sn,
                package: package,
                current: currentStatus()
            ) { _, _ in }
        }

        var reachedReceiptRead = false
        for _ in 0..<100 {
            if channel.delayedReadCount > 0 {
                reachedReceiptRead = true
                break
            }
            try await Task.sleep(for: .milliseconds(5))
        }
        #expect(reachedReceiptRead)
        client.cancel()

        do {
            _ = try await task.value
            Issue.record("Expected cancellation")
        } catch let error as WaterOTAError {
            #expect(error == .cancelled)
        }
        #expect(channel.closed)
        #expect(!channel.sentCommit)
    }

    private func expectOTAError(
        _ expected: WaterOTAError,
        _ operation: () async throws -> Void
    ) async {
        do {
            try await operation()
            Issue.record("Expected \(expected)")
        } catch let error as WaterOTAError {
            #expect(error == expected)
        } catch {
            Issue.record("Unexpected error: \(error)")
        }
    }
}

private final class FakeWaterOTAChannelFactory: WaterOTAChannelFactory, @unchecked Sendable {
    let channel: FakeWaterOTAChannel
    private(set) var makeCount = 0
    private(set) var lastHost: String?
    private(set) var lastPort: UInt16?
    private(set) var lastTimeout: TimeInterval?

    init(channel: FakeWaterOTAChannel) {
        self.channel = channel
    }

    func makeChannel(
        host: String,
        port: UInt16,
        timeout: TimeInterval
    ) async throws -> any WaterOTAChannel {
        makeCount += 1
        lastHost = host
        lastPort = port
        lastTimeout = timeout
        return channel
    }
}

private final class FakeWaterOTAChannel: WaterOTAChannel, @unchecked Sendable {
    let token: Data
    let sn: String
    let challenge: String
    let imageSize: Int
    let deviceErrors: [Int: String]
    let wrongOffsets: Set<Int>
    let dropAfterCommit: Bool

    private(set) var manifest: Data?
    private(set) var imageReceived = Data()
    private(set) var chunkLengths: [Int] = []
    private(set) var sentCommit = false
    private(set) var closed = false
    var readDelay: Duration = .zero
    private(set) var delayedReadCount = 0
    private var readCallCount = 0

    private var sequence = 0
    private var buffer: Data
    private let key: SymmetricKey

    init(
        token: Data,
        sn: String,
        challenge: String,
        imageSize: Int,
        deviceErrors: [Int: String] = [:],
        wrongOffsets: Set<Int> = [],
        dropAfterCommit: Bool = false
    ) {
        self.token = token
        self.sn = sn
        self.challenge = challenge
        self.imageSize = imageSize
        self.deviceErrors = deviceErrors
        self.wrongOffsets = wrongOffsets
        self.dropAfterCommit = dropAfterCommit
        key = SymmetricKey(data: token)
        var initial = Data(challenge.utf8)
        initial.append(0x0A)
        buffer = initial
    }

    func read(count: Int) async throws -> Data {
        if closed { throw WaterOTAError.cancelled }
        readCallCount += 1
        if readDelay != .zero, readCallCount > 1 {
            delayedReadCount += 1
            try? await Task.sleep(for: readDelay)
            if closed { throw WaterOTAError.cancelled }
        }
        guard count > 0, buffer.count >= count else {
            throw WaterOTAError.unreachable
        }
        let result = Data(buffer.prefix(count))
        buffer.removeFirst(count)
        return result
    }

    func write(_ data: Data) async throws {
        if closed { throw WaterOTAError.cancelled }
        guard data.count >= 4 else { throw WaterOTAError.invalidResponse }
        let size = data.prefix(4).reduce(0) { $0 * 256 + Int($1) }
        guard data.count == 4 + size else { throw WaterOTAError.invalidResponse }
        let box: AES.GCM.SealedBox
        let plain: Data
        do {
            box = try AES.GCM.SealedBox(combined: data.dropFirst(4))
            plain = try AES.GCM.open(
                box,
                using: key,
                authenticating: Data("\(sn):\(challenge):ota-in:\(sequence)".utf8)
            )
        } catch {
            throw WaterOTAError.invalidResponse
        }

        var isCommit = false
        if sequence == 0 {
            manifest = plain
        } else if plain == Data("COMMIT".utf8) {
            sentCommit = true
            isCommit = true
            guard imageReceived.count == imageSize else {
                throw WaterOTAError.invalidResponse
            }
        } else {
            guard (1...4096).contains(plain.count),
                  imageReceived.count + plain.count <= imageSize
            else {
                throw WaterOTAError.invalidResponse
            }
            imageReceived.append(plain)
            chunkLengths.append(plain.count)
        }

        if let code = deviceErrors[sequence] {
            appendReply(["ok": false, "error": code])
            return
        }
        if isCommit, dropAfterCommit {
            return
        }

        var offset = imageReceived.count
        if wrongOffsets.contains(sequence) { offset += 1 }
        if sequence == 0 { offset = 0 }
        appendReply(["ok": true, "offset": offset, "error": NSNull()])
        sequence += 1
    }

    func close() {
        closed = true
    }

    private func appendReply(_ object: [String: Any]) {
        guard let plain = try? JSONSerialization.data(withJSONObject: object) else {
            return
        }
        let aad = Data("\(sn):\(challenge):ota-out:\(sequence)".utf8)
        guard let box = try? AES.GCM.seal(plain, using: key, authenticating: aad),
              let combined = box.combined
        else {
            return
        }
        var length = UInt32(combined.count).bigEndian
        var frame = Data()
        withUnsafeBytes(of: &length) { frame.append(contentsOf: $0) }
        frame.append(combined)
        buffer.append(frame)
    }
}
