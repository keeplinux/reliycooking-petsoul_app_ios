import Foundation

/// One short, authenticated LAN request. Each call opens a new TCP connection,
/// reads the device's fresh challenge, sends one encrypted command and validates
/// the encrypted receipt. Commands are never retried.
@MainActor
public final class WaterLANClient {
    public static let controlPort: UInt16 = 42831

    private let factory: any WaterLANChannelFactory
    private let timeout: TimeInterval
    private let makeRequestID: @Sendable () -> String

    public init(
        factory: any WaterLANChannelFactory = NetworkWaterLANChannelFactory(),
        timeout: TimeInterval = 9,
        requestID: @escaping @Sendable () -> String = {
            UUID().uuidString.lowercased()
        }
    ) {
        self.factory = factory
        self.timeout = timeout
        self.makeRequestID = requestID
    }

    public func request(
        credential: DeviceCredential,
        sn: String,
        command: WaterLANCommand
    ) async throws -> WaterLANState {
        let plain = try await requestPlaintext(
            credential: credential,
            sn: sn,
            command: command
        )
        return try WaterLANWire.state(fromPlaintext: plain)
    }

    /// Lists the photos kept by the device. Older firmware that lacks the
    /// `photos` capability may time out or refuse this request.
    public func listPhotos(
        credential: DeviceCredential,
        sn: String
    ) async throws -> [WaterLANPhotoSummary] {
        let plain = try await requestPlaintext(
            credential: credential,
            sn: sn,
            command: .photoList
        )
        return try WaterLANWire.photoList(fromPlaintext: plain)
    }

    /// Fetches one photo. Passing nil `id` asks firmware to capture a fresh
    /// photo first; passing an id from `listPhotos` reads that existing photo.
    public func fetchPhoto(
        credential: DeviceCredential,
        sn: String,
        id: Int? = nil,
        onProgress: @escaping @MainActor (Int, Int) -> Void = { _, _ in }
    ) async throws -> WaterLANPhotoCapture {
        if let id, !(0...0xFFFFFFFF).contains(id) {
            throw WaterLANError.malformedResponse
        }
        let first = try await requestPhotoChunk(
            credential: credential,
            sn: sn,
            index: 0,
            id: id
        )
        if let id, first.id != id {
            throw WaterLANError.malformedResponse
        }
        var assembler = try WaterLANPhotoAssembler(first: first)
        onProgress(assembler.nextIndex, assembler.total)
        while !assembler.isComplete {
            try Task.checkCancellation()
            let chunk = try await requestPhotoChunk(
                credential: credential,
                sn: sn,
                index: assembler.nextIndex,
                id: first.id
            )
            try assembler.append(chunk)
            onProgress(assembler.nextIndex, assembler.total)
        }
        return try assembler.finish()
    }

    /// Captures a fresh photo. The first `photo` request omits `id`; later
    /// chunks reference the returned id and are strictly ordered. Each chunk
    /// uses its own authenticated control connection, as firmware specifies.
    public func capturePhoto(
        credential: DeviceCredential,
        sn: String,
        onProgress: @escaping @MainActor (Int, Int) -> Void = { _, _ in }
    ) async throws -> WaterLANPhotoCapture {
        try await fetchPhoto(
            credential: credential,
            sn: sn,
            id: nil,
            onProgress: onProgress
        )
    }

    private func requestPhotoChunk(
        credential: DeviceCredential,
        sn: String,
        index: Int,
        id: Int?
    ) async throws -> WaterLANPhotoChunk {
        let plain = try await requestPlaintext(
            credential: credential,
            sn: sn,
            command: .photo(index: index, id: id)
        )
        return try WaterLANWire.photoChunk(fromPlaintext: plain)
    }

    private func requestPlaintext(
        credential: DeviceCredential,
        sn: String,
        command: WaterLANCommand
    ) async throws -> Data {
        guard WaterLANWire.isValidSerial(sn) else {
            throw WaterLANError.invalidCredential
        }

        let channel: any WaterLANChannel
        do {
            channel = try await factory.makeChannel(
                host: credential.ip,
                port: Self.controlPort,
                timeout: timeout
            )
        } catch let error as WaterLANError {
            throw error
        } catch {
            throw WaterLANError.unreachable
        }
        defer { channel.close() }

        do {
            let challengeLine = try await channel.readLine(
                limit: WaterLANWire.challengeLineLimit
            )
            let challenge = try WaterLANWire.challenge(from: challengeLine)
            let requestId = makeRequestID()
            let line = try WaterLANWire.requestLine(
                token: credential.token,
                sn: sn,
                challenge: challenge,
                command: command,
                requestId: requestId
            )
            try await channel.writeLine(line)
            let responseLine = try await channel.readLine(
                limit: WaterLANWire.responseLineLimit
            )
            return try WaterLANWire.plaintext(
                from: responseLine,
                token: credential.token,
                sn: sn,
                challenge: challenge,
                requestId: requestId
            )
        } catch let error as WaterLANError {
            throw error
        } catch {
            throw WaterLANError.unreachable
        }
    }
}
