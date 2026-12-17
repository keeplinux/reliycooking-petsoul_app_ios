import Foundation

/// WiFi requirements shared with the firmware provisioning endpoint.
public enum WifiRules {
    public static func issue(ssid: String, password: String) -> String? {
        if ssid.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            || ssid.utf8.contains(0)
            || ssid.utf8.count > 32
        {
            return "请输入有效的 WiFi 名称（不超过 32 字节）"
        }
        if password.utf8.contains(0)
            || password.utf8.count < 8
            || password.utf8.count > 63
        {
            return "WiFi 密码应为 8–63 字节"
        }
        return nil
    }

    /// A suffix hint only. It must never block a submission on its own.
    public static func isFiveGHzHint(_ ssid: String) -> Bool {
        let value = ssid.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return value.hasSuffix("5g") || value.hasSuffix("5ghz")
    }
}
