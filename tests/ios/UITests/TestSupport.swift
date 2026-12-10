import XCTest

extension XCTestCase {
    /// Print the simulator this test runs on. scripts/test-ios.sh logs the same
    /// UDID for the install step, so the two lines can be compared directly.
    func logRunningDevice() {
        let env = ProcessInfo.processInfo.environment
        var udid = env["SIMULATOR_UDID"] ?? ""
        if udid.isEmpty {
            let home = NSHomeDirectory()
            if let range = home.range(of: "Devices/[0-9A-Fa-f-]{36}", options: .regularExpression) {
                udid = String(home[range].dropFirst("Devices/".count))
            }
        }
        let name = env["SIMULATOR_DEVICE_NAME"] ?? "unknown"
        print("[UITest] running on simulator: \(name) (UDID=\(udid.isEmpty ? "unknown" : udid))")
    }
}
