import CryptoKit
import DeviceProtocol
import Foundation
import Security

public enum DeviceCredentialStoreError: Error, LocalizedError, Equatable, Sendable {
    case invalidIdentity
    case keychain(Int32)
    case corruptCredential

    public var errorDescription: String? {
        switch self {
        case .invalidIdentity:
            "无效的账号或设备序列号"
        case .keychain:
            "设备凭据保存失败，请重试"
        case .corruptCredential:
            "设备凭据已损坏，请重新扫码配网"
        }
    }
}

public protocol DeviceCredentialStore: Sendable {
    /// Returns `true` when a new Keychain item was created, `false` on update.
    @discardableResult
    func save(
        _ credential: DeviceCredential,
        accountID: String,
        sn: String
    ) throws -> Bool

    func credential(accountID: String, sn: String) throws -> DeviceCredential?
    func remove(accountID: String, sn: String) throws
}

/// Per-account/per-device Keychain storage for the water LAN credential.
/// Only the IPv4 address and 32-byte token are stored, under
/// `WhenUnlockedThisDeviceOnly`; the account ID is hashed into the Keychain key.
public final class KeychainDeviceCredentialStore: DeviceCredentialStore, Sendable {
    public static let defaultService = "com.pawlink.silifield.water.lan.v1"

    private let service: String

    public init(service: String = KeychainDeviceCredentialStore.defaultService) {
        self.service = service
    }

    public func save(
        _ credential: DeviceCredential,
        accountID: String,
        sn: String
    ) throws -> Bool {
        let selector = try query(accountID: accountID, sn: sn)
        guard let ipv4 = DeviceCredential.ipv4Bytes(credential.ip) else {
            throw DeviceCredentialStoreError.invalidIdentity
        }
        let data = ipv4 + credential.token
        let attributes: [String: Any] = [
            kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly,
            kSecValueData as String: data,
        ]
        let updateStatus = SecItemUpdate(selector as CFDictionary, attributes as CFDictionary)
        if updateStatus == errSecSuccess {
            return false
        }
        guard updateStatus == errSecItemNotFound else {
            throw DeviceCredentialStoreError.keychain(updateStatus)
        }
        let add = selector.merging(attributes) { _, new in new }
        let addStatus = SecItemAdd(add as CFDictionary, nil)
        guard addStatus == errSecSuccess else {
            throw DeviceCredentialStoreError.keychain(addStatus)
        }
        return true
    }

    public func credential(accountID: String, sn: String) throws -> DeviceCredential? {
        var query = try query(accountID: accountID, sn: sn)
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        if status == errSecItemNotFound {
            return nil
        }
        guard status == errSecSuccess,
              let data = result as? Data,
              data.count == 36
        else {
            if status == errSecSuccess {
                throw DeviceCredentialStoreError.corruptCredential
            }
            throw DeviceCredentialStoreError.keychain(status)
        }
        let ip = data.prefix(4).map(String.init).joined(separator: ".")
        let token = Data(data.suffix(32))
        guard let credential = DeviceCredential(ip: ip, token: token) else {
            throw DeviceCredentialStoreError.corruptCredential
        }
        return credential
    }

    public func remove(accountID: String, sn: String) throws {
        let query = try query(accountID: accountID, sn: sn)
        let status = SecItemDelete(query as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else {
            throw DeviceCredentialStoreError.keychain(status)
        }
    }

    private func query(accountID: String, sn: String) throws -> [String: Any] {
        guard !accountID.isEmpty,
              accountID.utf8.count <= 256,
              WaterLANWire.isValidSerial(sn)
        else {
            throw DeviceCredentialStoreError.invalidIdentity
        }
        let hashed = DeviceHex.encode(
            Data(SHA256.hash(data: Data(accountID.utf8)))
        )
        return [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: "\(hashed).\(sn)",
        ]
    }
}
