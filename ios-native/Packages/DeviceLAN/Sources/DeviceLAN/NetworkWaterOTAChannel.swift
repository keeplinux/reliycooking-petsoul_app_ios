import Foundation
import Network

public struct NetworkWaterOTAChannelFactory: WaterOTAChannelFactory {
    public init() {}

    public func makeChannel(
        host: String,
        port: UInt16,
        timeout: TimeInterval
    ) async throws -> any WaterOTAChannel {
        guard let address = IPv4Address(host),
              let endpointPort = NWEndpoint.Port(rawValue: port)
        else {
            throw WaterOTAError.unreachable
        }
        return NetworkWaterOTAChannel(
            host: address,
            port: endpointPort,
            timeout: timeout
        )
    }
}

private final class NetworkWaterOTAChannel: WaterOTAChannel, @unchecked Sendable {
    private struct ReadState {
        let continuation: CheckedContinuation<Data, Error>
        let count: Int
        var buffer: Data
    }

    private let queue = DispatchQueue(label: "com.pawlink.siliflow.device-ota")
    private let connection: NWConnection
    private let timeout: TimeInterval
    private var readState: ReadState?
    private var writeContinuation: CheckedContinuation<Void, Error>?
    private var readTimeout: DispatchWorkItem?
    private var writeTimeout: DispatchWorkItem?
    private var terminalError: WaterOTAError?
    private var closed = false

    init(host: IPv4Address, port: NWEndpoint.Port, timeout: TimeInterval) {
        let parameters = NWParameters.tcp
        parameters.requiredInterfaceType = .wifi
        parameters.preferNoProxies = true
        connection = NWConnection(host: .ipv4(host), port: port, using: parameters)
        self.timeout = timeout

        connection.stateUpdateHandler = { [weak self] state in
            guard case .failed = state, let self else { return }
            self.queue.async { [weak self] in
                self?.finish(.unreachable)
            }
        }
        connection.start(queue: queue)
    }

    func read(count: Int) async throws -> Data {
        guard count > 0 else { throw WaterOTAError.invalidResponse }
        return try await withCheckedThrowingContinuation {
            (continuation: CheckedContinuation<Data, Error>) in
            queue.async { [weak self] in
                guard let self else {
                    continuation.resume(throwing: WaterOTAError.unreachable)
                    return
                }
                if let terminalError = self.terminalError {
                    continuation.resume(throwing: terminalError)
                    return
                }
                guard self.readState == nil, self.writeContinuation == nil else {
                    continuation.resume(throwing: WaterOTAError.invalidResponse)
                    return
                }
                self.readState = ReadState(
                    continuation: continuation,
                    count: count,
                    buffer: Data()
                )
                self.scheduleReadTimeout()
                self.receiveNext()
            }
        }
    }

    func write(_ data: Data) async throws {
        try await withCheckedThrowingContinuation {
            (continuation: CheckedContinuation<Void, Error>) in
            queue.async { [weak self] in
                guard let self else {
                    continuation.resume(throwing: WaterOTAError.unreachable)
                    return
                }
                if let terminalError = self.terminalError {
                    continuation.resume(throwing: terminalError)
                    return
                }
                guard self.writeContinuation == nil, self.readState == nil else {
                    continuation.resume(throwing: WaterOTAError.invalidResponse)
                    return
                }
                self.writeContinuation = continuation
                self.scheduleWriteTimeout()
                self.connection.send(
                    content: data,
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

    private func scheduleReadTimeout() {
        let item = DispatchWorkItem { [weak self] in
            self?.finish(.timedOut)
        }
        readTimeout = item
        queue.asyncAfter(deadline: .now() + timeout, execute: item)
    }

    private func scheduleWriteTimeout() {
        let item = DispatchWorkItem { [weak self] in
            self?.finish(.timedOut)
        }
        writeTimeout = item
        queue.asyncAfter(deadline: .now() + timeout, execute: item)
    }

    private func receiveNext() {
        guard let read = readState, read.buffer.count < read.count else {
            if readState != nil { finish(.invalidResponse) }
            return
        }
        let remaining = read.count - read.buffer.count
        connection.receive(
            minimumIncompleteLength: 1,
            maximumLength: remaining
        ) { [weak self] data, _, isComplete, error in
            guard let self else { return }
            self.queue.async {
                self.receiveCompleted(
                    data: data,
                    isComplete: isComplete,
                    error: error
                )
            }
        }
    }

    private func receiveCompleted(
        data: Data?,
        isComplete: Bool,
        error: NWError?
    ) {
        guard var read = readState, !closed else { return }
        if error != nil {
            finish(.unreachable)
            return
        }
        if let data, !data.isEmpty {
            read.buffer.append(data)
            if read.buffer.count == read.count {
                readTimeout?.cancel()
                readTimeout = nil
                readState = nil
                read.continuation.resume(returning: read.buffer)
                return
            }
            readState = read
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
        writeTimeout?.cancel()
        writeTimeout = nil
        writeContinuation = nil
        continuation.resume()
    }

    /// Must run on `queue`.
    private func finish(_ reason: WaterOTAError) {
        guard !closed else { return }
        closed = true
        terminalError = reason
        readTimeout?.cancel()
        readTimeout = nil
        writeTimeout?.cancel()
        writeTimeout = nil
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
