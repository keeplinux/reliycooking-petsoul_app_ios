import Foundation
import XCTest

final class StageProbe: XCTestCase {
    func testCloudHealth() async throws {
        #if targetEnvironment(simulator)
        XCTFail("必须使用 iPhone 真机")
        #else
        let session = URLSession(configuration: .ephemeral)
        defer { session.finishTasksAndInvalidate() }
        for probe in ["live", "ready"] {
            let url = try XCTUnwrap(URL(string: "https://api.silifield.com/petsoul-stage/v1/" + probe))
            let request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 10)
            let (data, response) = try await session.data(for: request)
            let http = try XCTUnwrap(response as? HTTPURLResponse)
            XCTAssertEqual(http.statusCode, 200)
            XCTAssertEqual(http.url, url)
            XCTAssertEqual(http.mimeType, "application/json")
            let body = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: String])
            XCTAssertEqual(body["service"], "petsoul-stage")
            XCTAssertEqual(body["status"], probe)
            XCTAssertFalse(body["version", default: ""].isEmpty)
        }
        #endif
    }
}
