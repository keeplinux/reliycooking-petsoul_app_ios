import Foundation

/// A single short TCP request to the water device. `readLine` returns a line
/// without its trailing newline; `writeLine` adds the newline.
public protocol WaterLANChannel: Sendable {
    func readLine(limit: Int) async throws -> Data
    func writeLine(_ line: Data) async throws
    func close()
}

public protocol WaterLANChannelFactory: Sendable {
    func makeChannel(
        host: String,
        port: UInt16,
        timeout: TimeInterval
    ) async throws -> any WaterLANChannel
}
