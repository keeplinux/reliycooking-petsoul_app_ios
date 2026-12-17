import Foundation

public struct BLEAdvertisement: Equatable, Sendable {
    public let deviceID: String
    public let localName: String?
    public let rssi: Int

    public init(deviceID: String, localName: String?, rssi: Int) {
        self.deviceID = deviceID
        self.localName = localName
        self.rssi = rssi
    }
}

public enum BLETransportError: Error, Equatable, Sendable {
    case unsupported
    case unauthorized
    case poweredOff
    case notFound
    case connectionFailed
    case connectionTimeout
    case readFailed
    case writeFailed
    case notificationFailed
    case disconnected
    case timeout
    case unavailable
}

/// The small CoreBluetooth-shaped boundary used by the provisioning engine.
///
/// It is deliberately narrow: the engine only needs scanning, one connection,
/// reads, acknowledged writes and per-characteristic notification streams.
/// The production implementation owns a `CBCentralManager`; tests provide an
/// in-memory peripheral with the same framing and AES-GCM rules as firmware.
@MainActor
public protocol BLETransport: Sendable {
    func initialize() async throws
    func isEnabled() async -> Bool
    func scan(serviceUUIDs: [String], duration: TimeInterval) async throws -> [BLEAdvertisement]
    func connect(deviceID: String, serviceUUIDs: [String], timeout: TimeInterval) async throws
    func disconnect(deviceID: String) async
    func read(deviceID: String, serviceUUID: String, characteristic: String) async throws -> Data
    func readRSSI(deviceID: String) async throws -> Int
    func write(
        deviceID: String,
        serviceUUID: String,
        characteristic: String,
        data: Data
    ) async throws
    func notifications(
        deviceID: String,
        serviceUUID: String,
        characteristic: String
    ) async throws -> AsyncThrowingStream<Data, Error>
    func stopNotifications(
        deviceID: String,
        serviceUUID: String,
        characteristic: String
    ) async
}
