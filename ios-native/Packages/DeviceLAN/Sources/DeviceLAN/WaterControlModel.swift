import Combine
import Foundation

@MainActor
public protocol WaterLANRequesting: AnyObject {
    func request(
        credential: DeviceCredential,
        sn: String,
        command: WaterLANCommand
    ) async throws -> WaterLANState
}

extension WaterLANClient: WaterLANRequesting {}

/// Foreground control state for one paired water device.
///
/// Status requests and user commands share a small serial queue. A status poll
/// is only queued when nothing else is pending, so the two-second cadence never
/// races a button action. Any transport or receipt failure marks the view stale
/// and requires an explicit retry; a device refusal keeps the last state but
/// surfaces the error to the user.
@MainActor
public final class WaterControlModel: ObservableObject {
    public enum SyncSource: Equatable, Sendable {
        case connecting
        case lan
        case cloud
        case offline
    }

    public let sn: String
    @Published public private(set) var state: WaterLANState?
    @Published public private(set) var lastUpdated: Date?
    @Published public private(set) var isSending = false
    @Published public private(set) var isRefreshing = false
    @Published public private(set) var lastError: WaterLANError?
    @Published public private(set) var needsRetry = false
    @Published public private(set) var syncSource: SyncSource = .connecting
    @Published public private(set) var cloudOnline: Bool?
    @Published public private(set) var cloudLastSeen: Date?

    public var canControl: Bool {
        syncSource == .lan && state != nil && !isSending && !needsRetry
    }

    private struct Operation {
        let command: WaterLANCommand
        let userInitiated: Bool
        let epoch: Int
    }

    private let credential: DeviceCredential
    private let requester: any WaterLANRequesting
    private let cloudSync: (any WaterCloudSyncing)?
    private let pollInterval: Duration

    private var pollTask: Task<Void, Never>?
    private var workerTask: Task<Void, Never>?
    private var cloudPollTask: Task<Void, Never>?
    private var lastCloudProbeAt: Date?
    private var pendingOperations: [Operation] = []
    private var pendingControls = 0
    private var connectionEpoch = 0
    private var pollGeneration = 0

    public init(
        sn: String,
        credential: DeviceCredential,
        requester: any WaterLANRequesting,
        cloudSync: (any WaterCloudSyncing)? = nil,
        pollInterval: Duration = .seconds(2)
    ) {
        self.sn = sn
        self.credential = credential
        self.requester = requester
        self.cloudSync = cloudSync
        self.pollInterval = pollInterval
    }

    public func start() {
        guard pollTask == nil, !needsRetry else { return }
        pollGeneration &+= 1
        let generation = pollGeneration
        pollTask = Task { [weak self] in
            await self?.poll(generation: generation)
        }
    }

    public func pause() {
        pollGeneration &+= 1
        pollTask?.cancel()
        pollTask = nil
        cloudPollTask?.cancel()
        cloudPollTask = nil
        isRefreshing = false
    }

    /// Stops polling and waits for a request that is already in flight. The
    /// callback then keeps the connection idle while an OTA sheet is open.
    public func pauseForUpgrade() async {
        pause()
        if let workerTask {
            await workerTask.value
        }
    }

    public func retry() {
        guard needsRetry || syncSource == .cloud else { return }
        cloudPollTask?.cancel()
        cloudPollTask = nil
        needsRetry = false
        lastError = nil
        syncSource = .connecting
        start()
    }

    public func send(_ command: WaterLANCommand) {
        guard canControl else { return }
        pendingControls += 1
        isSending = true
        enqueue(
            Operation(
                command: command,
                userInitiated: true,
                epoch: connectionEpoch
            )
        )
    }

    private func poll(generation: Int) async {
        defer {
            if generation == pollGeneration {
                pollTask = nil
                isRefreshing = false
            }
        }
        while !Task.isCancelled, !needsRetry {
            if workerTask == nil, pendingOperations.isEmpty, pendingControls == 0 {
                isRefreshing = true
                enqueue(
                    Operation(
                        command: .status,
                        userInitiated: false,
                        epoch: connectionEpoch
                    )
                )
            }
            do {
                try await Task.sleep(for: pollInterval)
            } catch {
                return
            }
        }
    }

    private func enqueue(_ operation: Operation) {
        pendingOperations.append(operation)
        guard workerTask == nil else { return }
        workerTask = Task { [weak self] in
            await self?.runOperations()
        }
    }

    private func runOperations() async {
        while !Task.isCancelled, let operation = pendingOperations.first {
            pendingOperations.removeFirst()
            if operation.epoch != connectionEpoch {
                if operation.userInitiated { finishControl() }
                continue
            }
            await perform(
                operation.command,
                userInitiated: operation.userInitiated
            )
            if operation.userInitiated { finishControl() }
        }
        isRefreshing = false
        workerTask = nil
    }

    private func perform(_ command: WaterLANCommand, userInitiated: Bool) async {
        do {
            let newState = try await requester.request(
                credential: credential,
                sn: sn,
                command: command
            )
            state = newState.mergingContinuity(from: state)
            lastUpdated = Date()
            lastError = nil
            syncSource = .lan
            probeCloudStatusIfNeeded()
        } catch let error as WaterLANError {
            lastError = error
            if error == .deviceRefused, userInitiated, command != .status {
                return
            }
            connectionEpoch &+= 1
            stopPollingAfterFailure()
            if await tryCloudFallback() {
                return
            }
            syncSource = .offline
            needsRetry = true
        } catch {
            lastError = .unreachable
            connectionEpoch &+= 1
            stopPollingAfterFailure()
            if await tryCloudFallback() {
                return
            }
            syncSource = .offline
            needsRetry = true
        }
    }

    private func probeCloudStatusIfNeeded() {
        guard let cloudSync else { return }
        let now = Date()
        if let last = lastCloudProbeAt, now.timeIntervalSince(last) < 15 {
            return
        }
        lastCloudProbeAt = now
        Task { [weak self] in
            guard let self else { return }
            if let snapshot = try? await cloudSync.fetchState(sn: self.sn, credential: self.credential) {
                self.cloudOnline = snapshot.online
                self.cloudLastSeen = snapshot.lastSeenAt
            }
        }
    }

    private func tryCloudFallback() async -> Bool {
        guard let cloudSync else { return false }
        guard let snapshot = try? await cloudSync.fetchState(sn: sn, credential: credential),
              let cloudState = snapshot.state
        else {
            return false
        }
        applyCloudSnapshot(snapshot, cloudState: cloudState)
        startCloudPolling()
        return true
    }

    private func applyCloudSnapshot(_ snapshot: WaterCloudSnapshot, cloudState: WaterLANState) {
        state = cloudState.mergingContinuity(from: state)
        lastUpdated = snapshot.lastSeenAt ?? snapshot.syncedAt
        cloudOnline = snapshot.online
        cloudLastSeen = snapshot.lastSeenAt
        syncSource = .cloud
        lastError = nil
        needsRetry = false
    }

    private func startCloudPolling() {
        guard let cloudSync, cloudPollTask == nil else { return }
        cloudPollTask = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(5))
                guard !Task.isCancelled, let self, self.syncSource == .cloud else { return }
                if let snapshot = try? await cloudSync.fetchState(sn: self.sn, credential: self.credential) {
                    self.cloudOnline = snapshot.online
                    self.cloudLastSeen = snapshot.lastSeenAt
                    if let cloudState = snapshot.state {
                        self.state = cloudState.mergingContinuity(from: self.state)
                        self.lastUpdated = snapshot.lastSeenAt ?? snapshot.syncedAt
                    }
                }
            }
        }
    }

    private func stopPollingAfterFailure() {
        guard pollTask != nil else { return }
        pollGeneration &+= 1
        pollTask?.cancel()
        pollTask = nil
        isRefreshing = false
    }

    private func finishControl() {
        pendingControls = max(0, pendingControls - 1)
        isSending = pendingControls > 0
    }
}
