import Foundation

/// Raw bytes on the dedicated OTA port. Reads return exactly the requested
/// number of bytes and writes wait until the frame has been handed to TCP.
public protocol WaterOTAChannel: Sendable {
    func read(count: Int) async throws -> Data
    func write(_ data: Data) async throws
    func close()
}

public protocol WaterOTAChannelFactory: Sendable {
    func makeChannel(
        host: String,
        port: UInt16,
        timeout: TimeInterval
    ) async throws -> any WaterOTAChannel
}
