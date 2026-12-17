import Foundation

/// The local account shown in the current prototype.
///
/// Real authentication is intentionally outside this module. The account shape
/// keeps the distinction between the local demo account and future signed-in
/// accounts explicit, so persistence and UI never have to infer it from a
/// display name.
public struct Account: Codable, Hashable, Sendable, Identifiable {
    public enum Method: String, Codable, Hashable, Sendable {
        case demo
        case phone
        case wechat
    }

    public let id: String
    public let method: Method
    public let identifier: String

    public init(id: String, method: Method, identifier: String) {
        self.id = id
        self.method = method
        self.identifier = identifier
    }

    public static let localDemo = Account(
        id: "demo:local",
        method: .demo,
        identifier: "本机演示账号"
    )

    public var displayName: String {
        switch method {
        case .demo:
            "本机演示账号"
        case .phone:
            "手机号账号"
        case .wechat:
            "微信账号"
        }
    }
}

public enum AccountRules {
    public static func isValidPhone(_ value: String) -> Bool {
        value.wholeMatch(of: /1\d{10}/) != nil
    }

    public static func isValidWechat(_ value: String) -> Bool {
        value.wholeMatch(of: /[A-Za-z][A-Za-z0-9_-]{5,19}/) != nil
    }

    public static func isValid(_ value: String, method: Account.Method) -> Bool {
        let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
        return switch method {
        case .demo:
            !trimmed.isEmpty
        case .phone:
            isValidPhone(trimmed)
        case .wechat:
            isValidWechat(trimmed)
        }
    }

    public static func accountID(method: Account.Method, identifier: String) -> String {
        "\(method.rawValue):\(identifier.trimmingCharacters(in: .whitespacesAndNewlines))"
    }

    public static func mask(method: Account.Method, identifier: String) -> String {
        if method == .phone, identifier.count >= 7 {
            return "\(identifier.prefix(3))****\(identifier.suffix(4))"
        }
        if identifier.count <= 3 {
            return identifier
        }
        return "\(identifier.prefix(2))***\(identifier.suffix(2))"
    }
}
