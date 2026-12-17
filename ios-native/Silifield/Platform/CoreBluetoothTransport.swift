import CoreBluetooth
import DeviceLink
import DeviceProtocol
import Foundation

/// CoreBluetooth implementation of the narrow transport used by the
/// provisioning engine. All state stays on the main actor. CoreBluetooth is
/// created with the main queue, so delegate callbacks arrive on that actor.
@MainActor
final class CoreBluetoothTransport: NSObject, BLETransport {
    private struct ValueState {
        var data: Data?
        var generation = 0
        var error: BLETransportError?
    }

    private enum NotificationState {
        case enabling
        case enabled
        case disabled
        case failed
    }

    private var central: CBCentralManager?
    private var peripherals: [String: CBPeripheral] = [:]
    private var characteristics: [String: [String: CBCharacteristic]] = [:]
    private var readyDevices: Set<String> = []
    private var connectFailures: [String: BLETransportError] = [:]
    private var discoveryFailures: [String: BLETransportError] = [:]
    private var lastRSSI: [String: Int] = [:]

    private var isScanning = false
    private var scanResults: [String: BLEAdvertisement] = [:]

    private var valueStates: [String: ValueState] = [:]
    private var notificationStates: [String: NotificationState] = [:]
    private var notificationContinuations: [
        String: AsyncThrowingStream<Data, Error>.Continuation
    ] = [:]
    private var writeGenerations: [String: Int] = [:]
    private var writeErrors: [String: BLETransportError] = [:]

    private static let pollInterval = Duration.milliseconds(25)
    private static let readTimeout: TimeInterval = 6
    private static let writeTimeout: TimeInterval = 6
    private static let notificationTimeout: TimeInterval = 6
    private static let initializeTimeout: TimeInterval = 10

    func initialize() async throws {
        if central == nil {
            central = CBCentralManager(delegate: self, queue: .main)
        }
        let deadline = Date().addingTimeInterval(Self.initializeTimeout)
        while Date() < deadline {
            guard let central else { throw BLETransportError.unavailable }
            switch central.state {
            case .poweredOn:
                return
            case .unsupported:
                throw BLETransportError.unsupported
            case .unauthorized:
                throw BLETransportError.unauthorized
            case .poweredOff:
                throw BLETransportError.poweredOff
            case .unknown, .resetting:
                try await Task.sleep(for: Self.pollInterval)
            @unknown default:
                throw BLETransportError.unavailable
            }
        }
        throw BLETransportError.unavailable
    }

    func isEnabled() async -> Bool {
        central?.state == .poweredOn
    }

    func scan(
        serviceUUIDs: [String],
        duration: TimeInterval
    ) async throws -> [BLEAdvertisement] {
        guard let central else { throw BLETransportError.unavailable }
        switch central.state {
        case .poweredOn:
            break
        case .unsupported:
            throw BLETransportError.unsupported
        case .unauthorized:
            throw BLETransportError.unauthorized
        case .poweredOff:
            throw BLETransportError.poweredOff
        default:
            throw BLETransportError.unavailable
        }
        guard !isScanning else { throw BLETransportError.unavailable }

        isScanning = true
        scanResults.removeAll()
        central.scanForPeripherals(
            withServices: serviceUUIDs.map { CBUUID(string: $0) },
            options: [CBCentralManagerScanOptionAllowDuplicatesKey: true]
        )
        do {
            try await Task.sleep(for: .seconds(duration))
        } catch {
            central.stopScan()
            isScanning = false
            throw error
        }
        central.stopScan()
        isScanning = false
        return Array(scanResults.values)
    }

    func connect(
        deviceID: String,
        serviceUUIDs: [String],
        timeout: TimeInterval
    ) async throws {
        guard let central else { throw BLETransportError.unavailable }
        guard central.state == .poweredOn else {
            throw central.state == .poweredOff
                ? BLETransportError.poweredOff
                : BLETransportError.unavailable
        }
        guard let peripheral = peripherals[deviceID] else {
            throw BLETransportError.notFound
        }
        connectFailures.removeValue(forKey: deviceID)
        discoveryFailures.removeValue(forKey: deviceID)
        readyDevices.remove(deviceID)
        characteristics[deviceID] = [:]
        peripheral.delegate = self

        let deadline = Date().addingTimeInterval(timeout)
        var connectSucceeded = false
        defer {
            if !connectSucceeded, peripheral.state != .disconnected {
                central.cancelPeripheralConnection(peripheral)
            }
        }
        if peripheral.state != .connected {
            central.connect(peripheral, options: nil)
            while Date() < deadline, peripheral.state != .connected {
                if let failure = connectFailures.removeValue(forKey: deviceID) {
                    throw failure
                }
                try await Task.sleep(for: Self.pollInterval)
            }
            guard peripheral.state == .connected else {
                central.cancelPeripheralConnection(peripheral)
                throw connectFailures.removeValue(forKey: deviceID)
                    ?? BLETransportError.connectionTimeout
            }
        }

        peripheral.discoverServices(serviceUUIDs.map { CBUUID(string: $0) })
        while Date() < deadline {
            if let failure = discoveryFailures.removeValue(forKey: deviceID) {
                central.cancelPeripheralConnection(peripheral)
                throw failure
            }
            if readyDevices.contains(deviceID) {
                connectSucceeded = true
                return
            }
            if peripheral.state != .connected {
                throw BLETransportError.disconnected
            }
            try await Task.sleep(for: Self.pollInterval)
        }
        central.cancelPeripheralConnection(peripheral)
        throw BLETransportError.connectionTimeout
    }

    func disconnect(deviceID: String) async {
        finishNotifications(deviceID: deviceID, error: .disconnected)
        readyDevices.remove(deviceID)
        characteristics[deviceID] = [:]
        guard let peripheral = peripherals[deviceID] else { return }
        if peripheral.state != .disconnected {
            central?.cancelPeripheralConnection(peripheral)
            for _ in 0..<40 {
                if peripheral.state == .disconnected { break }
                try? await Task.sleep(for: Self.pollInterval)
            }
        }
    }

    func read(
        deviceID: String,
        serviceUUID: String,
        characteristic: String
    ) async throws -> Data {
        guard let peripheral = peripherals[deviceID],
              peripheral.state == .connected
        else {
            throw BLETransportError.disconnected
        }
        guard let characteristic = characteristicFor(
            deviceID: deviceID,
            uuid: characteristic
        ) else {
            throw BLETransportError.readFailed
        }

        let cacheKey = key(deviceID: deviceID, characteristic: characteristic.uuid)
        var state = valueStates[cacheKey] ?? ValueState()
        state.error = nil
        valueStates[cacheKey] = state
        let start = state.generation
        peripheral.readValue(for: characteristic)

        let deadline = Date().addingTimeInterval(Self.readTimeout)
        while Date() < deadline {
            if peripheral.state != .connected {
                throw BLETransportError.disconnected
            }
            if let current = valueStates[cacheKey], current.generation > start {
                if let error = current.error { throw error }
                guard let data = current.data else {
                    throw BLETransportError.readFailed
                }
                return data
            }
            try await Task.sleep(for: Self.pollInterval)
        }
        throw BLETransportError.timeout
    }

    /// The scan result is the freshest RSSI available on iOS without a
    /// deprecated callback. It is only used for a signal-strength hint.
    func readRSSI(deviceID: String) async throws -> Int {
        guard let peripheral = peripherals[deviceID],
              peripheral.state == .connected
        else {
            throw BLETransportError.disconnected
        }
        return lastRSSI[deviceID] ?? 0
    }

    func write(
        deviceID: String,
        serviceUUID: String,
        characteristic: String,
        data: Data
    ) async throws {
        guard let peripheral = peripherals[deviceID],
              peripheral.state == .connected
        else {
            throw BLETransportError.disconnected
        }
        guard let characteristic = characteristicFor(
            deviceID: deviceID,
            uuid: characteristic
        ) else {
            throw BLETransportError.writeFailed
        }
        let canWrite = characteristic.properties.contains(.write)
        let canWriteWithoutResponse = characteristic.properties.contains(.writeWithoutResponse)
        guard canWrite || canWriteWithoutResponse else {
            throw BLETransportError.writeFailed
        }

        let type: CBCharacteristicWriteType = canWrite ? .withResponse : .withoutResponse
        let cacheKey = key(deviceID: deviceID, characteristic: characteristic.uuid)
        let start = writeGenerations[cacheKey] ?? 0
        writeErrors[cacheKey] = nil
        peripheral.writeValue(data, for: characteristic, type: type)
        if type == .withoutResponse {
            return
        }

        let deadline = Date().addingTimeInterval(Self.writeTimeout)
        while Date() < deadline {
            if peripheral.state != .connected {
                throw BLETransportError.disconnected
            }
            if (writeGenerations[cacheKey] ?? 0) > start {
                if let error = writeErrors[cacheKey] { throw error }
                return
            }
            try await Task.sleep(for: Self.pollInterval)
        }
        throw BLETransportError.timeout
    }

    func notifications(
        deviceID: String,
        serviceUUID: String,
        characteristic: String
    ) async throws -> AsyncThrowingStream<Data, Error> {
        guard let peripheral = peripherals[deviceID],
              peripheral.state == .connected
        else {
            throw BLETransportError.disconnected
        }
        guard let characteristic = characteristicFor(
            deviceID: deviceID,
            uuid: characteristic
        ) else {
            throw BLETransportError.notificationFailed
        }
        guard characteristic.properties.contains(.notify)
            || characteristic.properties.contains(.indicate)
        else {
            throw BLETransportError.notificationFailed
        }

        let cacheKey = key(deviceID: deviceID, characteristic: characteristic.uuid)
        finishNotification(key: cacheKey, error: .notificationFailed)
        notificationStates[cacheKey] = .enabling
        let stream = AsyncThrowingStream<Data, Error> { continuation in
            self.notificationContinuations[cacheKey] = continuation
        }
        peripheral.setNotifyValue(true, for: characteristic)

        var subscriptionEnabled = false
        defer {
            if !subscriptionEnabled {
                finishNotification(key: cacheKey, error: .notificationFailed)
                notificationStates.removeValue(forKey: cacheKey)
            }
        }
        let deadline = Date().addingTimeInterval(Self.notificationTimeout)
        while Date() < deadline {
            if peripheral.state != .connected {
                finishNotification(key: cacheKey, error: .disconnected)
                throw BLETransportError.disconnected
            }
            switch notificationStates[cacheKey] {
            case .enabled:
                subscriptionEnabled = true
                return stream
            case .failed, .disabled:
                finishNotification(key: cacheKey, error: .notificationFailed)
                throw BLETransportError.notificationFailed
            default:
                break
            }
            try await Task.sleep(for: Self.pollInterval)
        }
        finishNotification(key: cacheKey, error: .notificationFailed)
        peripheral.setNotifyValue(false, for: characteristic)
        throw BLETransportError.timeout
    }

    func stopNotifications(
        deviceID: String,
        serviceUUID: String,
        characteristic: String
    ) async {
        let cacheKey = key(
            deviceID: deviceID,
            characteristic: CBUUID(string: characteristic)
        )
        finishNotification(key: cacheKey, error: nil)
        notificationStates.removeValue(forKey: cacheKey)
        if let characteristic = characteristicFor(deviceID: deviceID, uuid: characteristic),
           characteristic.isNotifying
        {
            peripherals[deviceID]?.setNotifyValue(false, for: characteristic)
        }
    }

    private func characteristicFor(
        deviceID: String,
        uuid: String
    ) -> CBCharacteristic? {
        characteristics[deviceID]?[uuid.lowercased()]
    }

    private func key(deviceID: String, characteristic: CBUUID) -> String {
        key(deviceID: deviceID, characteristic: characteristic.uuidString)
    }

    private func key(deviceID: String, characteristic: String) -> String {
        "\(deviceID)#\(characteristic.lowercased())"
    }

    private func finishNotification(
        key: String,
        error: BLETransportError?
    ) {
        guard let continuation = notificationContinuations.removeValue(forKey: key) else {
            return
        }
        if error != nil {
            continuation.finish(throwing: error)
        } else {
            continuation.finish()
        }
    }

    private func finishNotifications(
        deviceID: String,
        error: BLETransportError
    ) {
        let prefix = "\(deviceID)#"
        let continuationKeys = notificationContinuations.keys.filter { $0.hasPrefix(prefix) }
        for key in continuationKeys {
            finishNotification(key: key, error: error)
        }
        let stateKeys = notificationStates.keys.filter { $0.hasPrefix(prefix) }
        for key in stateKeys {
            notificationStates.removeValue(forKey: key)
        }
    }

    private func handleValueUpdate(
        peripheral: CBPeripheral,
        characteristic: CBCharacteristic,
        error: Error?
    ) {
        let deviceID = peripheral.identifier.uuidString
        let cacheKey = key(deviceID: deviceID, characteristic: characteristic.uuid)
        var state = valueStates[cacheKey] ?? ValueState()
        state.generation += 1
        if let error {
            state.error = .readFailed
            state.data = nil
            valueStates[cacheKey] = state
            if notificationContinuations[cacheKey] != nil {
                finishNotification(key: cacheKey, error: .notificationFailed)
            }
            return
        }
        guard let data = characteristic.value else {
            state.error = .readFailed
            state.data = nil
            valueStates[cacheKey] = state
            return
        }
        state.error = nil
        state.data = data
        valueStates[cacheKey] = state
        notificationContinuations[cacheKey]?.yield(data)
    }

    private func handleDisconnect(_ peripheral: CBPeripheral) {
        let deviceID = peripheral.identifier.uuidString
        connectFailures[deviceID] = .disconnected
        discoveryFailures[deviceID] = .disconnected
        readyDevices.remove(deviceID)
        characteristics[deviceID] = [:]
        finishNotifications(deviceID: deviceID, error: .disconnected)
        let writeKeys = writeErrors.keys.filter { $0.hasPrefix("\(deviceID)#") }
        for cacheKey in writeKeys {
            writeErrors[cacheKey] = .disconnected
        }
    }
}

/// CoreBluetooth is an Objective-C delegate API and its callback queue is main.
/// The values are only ever handled synchronously on that queue; boxing them
/// lets `MainActor.assumeIsolated` receive them without pretending the API is
/// Sendable from other threads.
private struct CoreBluetoothValue<Value>: @unchecked Sendable {
    let value: Value
}

extension CoreBluetoothTransport: CBCentralManagerDelegate {
    nonisolated func centralManagerDidUpdateState(_ central: CBCentralManager) {
        let central = CoreBluetoothValue(value: central)
        MainActor.assumeIsolated {
            if central.value.state == .poweredOn {
                return
            }
            if central.value.state == .poweredOff
                || central.value.state == .unauthorized
                || central.value.state == .unsupported
            {
                self.isScanning = false
            }
        }
    }

    nonisolated func centralManager(
        _ central: CBCentralManager,
        didDiscover peripheral: CBPeripheral,
        advertisementData: [String: Any],
        rssi RSSI: NSNumber
    ) {
        let peripheral = CoreBluetoothValue(value: peripheral)
        let advertisementData = CoreBluetoothValue(value: advertisementData)
        let rssi = RSSI.intValue
        MainActor.assumeIsolated {
            guard self.isScanning else { return }
            let deviceID = peripheral.value.identifier.uuidString
            self.peripherals[deviceID] = peripheral.value
            let name = advertisementData.value[CBAdvertisementDataLocalNameKey] as? String
                ?? peripheral.value.name
            let previous = self.scanResults[deviceID]
            self.scanResults[deviceID] = BLEAdvertisement(
                deviceID: deviceID,
                localName: name ?? previous?.localName,
                rssi: rssi
            )
            self.lastRSSI[deviceID] = rssi
        }
    }

    nonisolated func centralManager(
        _ central: CBCentralManager,
        didConnect peripheral: CBPeripheral
    ) {
        let peripheral = CoreBluetoothValue(value: peripheral)
        MainActor.assumeIsolated {
            self.connectFailures.removeValue(
                forKey: peripheral.value.identifier.uuidString
            )
            peripheral.value.delegate = self
        }
    }

    nonisolated func centralManager(
        _ central: CBCentralManager,
        didFailToConnect peripheral: CBPeripheral,
        error: Error?
    ) {
        let peripheral = CoreBluetoothValue(value: peripheral)
        MainActor.assumeIsolated {
            self.connectFailures[peripheral.value.identifier.uuidString] = .connectionFailed
        }
    }

    nonisolated func centralManager(
        _ central: CBCentralManager,
        didDisconnectPeripheral peripheral: CBPeripheral,
        error: Error?
    ) {
        let peripheral = CoreBluetoothValue(value: peripheral)
        MainActor.assumeIsolated {
            self.handleDisconnect(peripheral.value)
        }
    }
}

extension CoreBluetoothTransport: CBPeripheralDelegate {
    nonisolated func peripheral(
        _ peripheral: CBPeripheral,
        didDiscoverServices error: Error?
    ) {
        let peripheral = CoreBluetoothValue(value: peripheral)
        MainActor.assumeIsolated {
            let deviceID = peripheral.value.identifier.uuidString
            if error != nil {
                self.discoveryFailures[deviceID] = .connectionFailed
                return
            }
            let services = peripheral.value.services ?? []
            guard !services.isEmpty else {
                self.discoveryFailures[deviceID] = .notFound
                return
            }
            for service in services {
                peripheral.value.discoverCharacteristics(nil, for: service)
            }
        }
    }

    nonisolated func peripheral(
        _ peripheral: CBPeripheral,
        didDiscoverCharacteristicsFor service: CBService,
        error: Error?
    ) {
        let peripheral = CoreBluetoothValue(value: peripheral)
        let service = CoreBluetoothValue(value: service)
        MainActor.assumeIsolated {
            let deviceID = peripheral.value.identifier.uuidString
            if error != nil {
                self.discoveryFailures[deviceID] = .connectionFailed
                return
            }
            let discovered = service.value.characteristics ?? []
            guard !discovered.isEmpty else {
                self.discoveryFailures[deviceID] = .notFound
                return
            }
            var values = self.characteristics[deviceID] ?? [:]
            for characteristic in discovered {
                values[characteristic.uuid.uuidString.lowercased()] = characteristic
            }
            self.characteristics[deviceID] = values
            self.readyDevices.insert(deviceID)
        }
    }

    nonisolated func peripheral(
        _ peripheral: CBPeripheral,
        didUpdateValueFor characteristic: CBCharacteristic,
        error: Error?
    ) {
        let peripheral = CoreBluetoothValue(value: peripheral)
        let characteristic = CoreBluetoothValue(value: characteristic)
        MainActor.assumeIsolated {
            self.handleValueUpdate(
                peripheral: peripheral.value,
                characteristic: characteristic.value,
                error: error
            )
        }
    }

    nonisolated func peripheral(
        _ peripheral: CBPeripheral,
        didWriteValueFor characteristic: CBCharacteristic,
        error: Error?
    ) {
        let peripheral = CoreBluetoothValue(value: peripheral)
        let characteristic = CoreBluetoothValue(value: characteristic)
        MainActor.assumeIsolated {
            let deviceID = peripheral.value.identifier.uuidString
            let cacheKey = self.key(
                deviceID: deviceID,
                characteristic: characteristic.value.uuid
            )
            self.writeGenerations[cacheKey, default: 0] += 1
            self.writeErrors[cacheKey] = error == nil ? nil : .writeFailed
        }
    }

    nonisolated func peripheral(
        _ peripheral: CBPeripheral,
        didUpdateNotificationStateFor characteristic: CBCharacteristic,
        error: Error?
    ) {
        let peripheral = CoreBluetoothValue(value: peripheral)
        let characteristic = CoreBluetoothValue(value: characteristic)
        MainActor.assumeIsolated {
            let deviceID = peripheral.value.identifier.uuidString
            let cacheKey = self.key(
                deviceID: deviceID,
                characteristic: characteristic.value.uuid
            )
            if error != nil {
                self.notificationStates[cacheKey] = .failed
            } else if characteristic.value.isNotifying {
                self.notificationStates[cacheKey] = .enabled
            } else {
                self.notificationStates[cacheKey] = .disabled
            }
        }
    }

    nonisolated func peripheral(
        _ peripheral: CBPeripheral,
        didReadRSSI RSSI: NSNumber,
        error: Error?
    ) {
        let peripheral = CoreBluetoothValue(value: peripheral)
        let rssi = RSSI.intValue
        MainActor.assumeIsolated {
            self.lastRSSI[peripheral.value.identifier.uuidString] = rssi
        }
    }
}
