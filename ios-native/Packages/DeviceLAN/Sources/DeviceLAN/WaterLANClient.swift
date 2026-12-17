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
            return try WaterLANWire.state(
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
