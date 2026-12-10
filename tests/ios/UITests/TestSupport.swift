import XCTest

extension XCTestCase {
    /// Print the device this test runs on. scripts/test-ios.sh logs the same
    /// UDID for the install step, so the two lines can be compared directly.
    func logRunningDevice() {
        let env = ProcessInfo.processInfo.environment
        var isSimulator = false
        var udid = env["SIMULATOR_UDID"] ?? ""
        if !udid.isEmpty {
            isSimulator = true
        } else {
            let home = NSHomeDirectory()
            if home.contains("/Library/Developer/CoreSimulator/Devices/") {
                isSimulator = true
                if let range = home.range(of: "Devices/[0-9A-Fa-f-]{36}", options: .regularExpression) {
                    udid = String(home[range].dropFirst("Devices/".count))
                }
            } else {
                udid = env["IOS_DEVICE_ID"] ?? env["TARGET_DEVICE_UNIQUEIdentifier"] ?? "unknown"
            }
        }
        let kind = isSimulator ? "simulator" : "physical device"
        print("[UITest] running on \(kind): UDID=\(udid)")
    }
}
