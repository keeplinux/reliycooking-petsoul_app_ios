import Foundation
import Network

public struct NetworkWaterLANChannelFactory: WaterLANChannelFactory {
    public init() {}

    public func makeChannel(
        host: String,
        port: UInt16,
        timeout: TimeInterval
    ) async throws -> any WaterLANChannel {
        guard let address = IPv4Address(host),
              let endpointPort = NWEndpoint.Port(rawValue: port)
        else {
            throw WaterLANError.invalidAddress
        }
        return NetworkWaterLANChannel(
            host: address,
            port: endpointPort,
            timeout: timeout
        )
    }
}

/// A single-request TCP channel for the water device LAN protocol. Network
/// callbacks and all mutable state stay on one serial queue.
private final class NetworkWaterLANChannel: WaterLANChannel, @unchecked Sendable {
    private struct ReadState {
        let continuation: CheckedContinuation<Data, Error>
        let limit: Int
        var buffer: Data
    }

    private let queue = DispatchQueue(label: "com.pawlink.siliflow.device-lan")
    private let connection: NWConnection
    private var readState: ReadState?
    private var writeContinuation: CheckedContinuation<Void, Error>?
    private var deadline: DispatchWorkItem?
    private var terminalError: WaterLANError?
    private var closed = false

    init(host: IPv4Address, port: NWEndpoint.Port, timeout: TimeInterval) {
        let parameters = NWParameters.tcp
        parameters.requiredInterfaceType = .wifi
        // Connect directly to the device rather than through a host proxy.
        parameters.preferNoProxies = true
        connection = NWConnection(host: .ipv4(host), port: port, using: parameters)

        connection.stateUpdateHandler = { [weak self] state in
            if case .failed = state {
                guard let self else { return }
                self.queue.async { [weak self] in
                    self?.finish(.unreachable)
                }
            }
        }
        connection.start(queue: queue)
        let timeoutItem = DispatchWorkItem { [weak self] in
            self?.finish(.timedOut)
        }
        deadline = timeoutItem
        queue.asyncAfter(deadline: .now() + timeout, execute: timeoutItem)
    }

    func readLine(limit: Int) async throws -> Data {
        try await withCheckedThrowingContinuation {
            (continuation: CheckedContinuation<Data, Error>) in
            queue.async { [weak self] in
                guard let self else {
                    continuation.resume(throwing: WaterLANError.unreachable)
                    return
                }
                if let terminalError = self.terminalError {
                    continuation.resume(throwing: terminalError)
                    return
                }
                guard self.readState == nil,
                      self.writeContinuation == nil,
                      limit > 1
                else {
                    continuation.resume(throwing: WaterLANError.unreachable)
                    return
                }
                self.readState = ReadState(
                    continuation: continuation,
                    limit: limit,
                    buffer: Data()
                )
                self.receiveNext()
            }
        }
    }

    func writeLine(_ line: Data) async throws {
        try await withCheckedThrowingContinuation {
            (continuation: CheckedContinuation<Void, Error>) in
            queue.async { [weak self] in
                guard let self else {
                    continuation.resume(throwing: WaterLANError.unreachable)
                    return
                }
                if let terminalError = self.terminalError {
                    continuation.resume(throwing: terminalError)
                    return
                }
                guard self.writeContinuation == nil, self.readState == nil else {
                    continuation.resume(throwing: WaterLANError.unreachable)
                    return
                }
                var payload = line
                payload.append(0x0A)
                self.writeContinuation = continuation
                self.connection.send(
                    content: payload,
                    completion: .contentProcessed { [weak self] error in
                        guard let self else { return }
                        self.queue.async {
                            self.writeCompleted(error: error)
                        }
                    }
                )
            }
        }
    }

    func close() {
        queue.async { [weak self] in
            self?.finish(.cancelled)
        }
    }

    private func receiveNext() {
        guard let read = readState, read.buffer.count < read.limit else {
            if readState != nil { finish(.malformedResponse) }
            return
        }
        let remaining = read.limit - read.buffer.count
        connection.receive(
            minimumIncompleteLength: 1,
            maximumLength: remaining
        ) { [weak self] data, _, isComplete, error in
            guard let self else { return }
            self.queue.async {
                self.receiveCompleted(data: data, isComplete: isComplete, error: error)
            }
        }
    }

    private func receiveCompleted(
        data: Data?,
        isComplete: Bool,
        error: NWError?
    ) {
        guard let read = readState, !closed else { return }
        if error != nil {
            finish(.unreachable)
            return
        }
        if let data, !data.isEmpty {
            var buffer = read.buffer
            buffer.append(data)
            if buffer.last == 0x0A {
                readState = nil
                read.continuation.resume(returning: Data(buffer.dropLast()))
                return
            }
            guard buffer.count < read.limit else {
                finish(.malformedResponse)
                return
            }
            readState = ReadState(
                continuation: read.continuation,
                limit: read.limit,
                buffer: buffer
            )
            receiveNext()
            return
        }
        if isComplete {
            finish(.unreachable)
            return
        }
        receiveNext()
    }

    private func writeCompleted(error: NWError?) {
        guard let continuation = writeContinuation else { return }
        if error != nil {
            finish(.unreachable)
            return
        }
        writeContinuation = nil
        continuation.resume()
    }

    /// Must run on `queue`.
    private func finish(_ reason: WaterLANError) {
        guard !closed else { return }
        closed = true
        terminalError = reason
        deadline?.cancel()
        deadline = nil
        if let read = readState {
            readState = nil
            read.continuation.resume(throwing: reason)
        }
        if let write = writeContinuation {
            writeContinuation = nil
            write.resume(throwing: reason)
        }
        connection.stateUpdateHandler = nil
        connection.cancel()
    }
}
