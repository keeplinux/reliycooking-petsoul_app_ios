import CryptoKit
import Foundation

public struct WaterCloudSnapshot: Equatable, Sendable {
    public let deviceId: String
    public let online: Bool
    public let lastSeenAt: Date?
    public let syncedAt: Date
    public let firmwareVersion: String?
    public let state: WaterLANState?

    public init(
        deviceId: String,
        online: Bool,
        lastSeenAt: Date?,
        syncedAt: Date,
        firmwareVersion: String?,
        state: WaterLANState?
    ) {
        self.deviceId = deviceId
        self.online = online
        self.lastSeenAt = lastSeenAt
        self.syncedAt = syncedAt
        self.firmwareVersion = firmwareVersion
        self.state = state
    }
}

public struct WaterCloudOTARelease: Codable, Equatable, Sendable {
    public let board: String
    public let build: Int
    public let size: Int
    public let sha256: String
    public let notes: String?
}

public enum WaterCloudError: Error, LocalizedError, Equatable, Sendable {
    case unauthorized
    case noRelease
    case unreachable
    case invalidResponse

    public var errorDescription: String? {
        switch self {
        case .unauthorized:
            "云端设备凭据未授权，请确认设备已登记云同步。"
        case .noRelease:
            "云端暂无新固件发布。"
        case .unreachable:
            "无法连接阿里云同步服务，请检查手机网络。"
        case .invalidResponse:
            "云端返回数据格式异常。"
        }
    }
}

public protocol WaterCloudSyncing: AnyObject, Sendable {
    func fetchState(
        sn: String,
        credential: DeviceCredential
    ) async throws -> WaterCloudSnapshot

    func fetchLatestOTA(
        sn: String,
        board: String,
        credential: DeviceCredential
    ) async throws -> WaterCloudOTARelease

    func downloadOTA(
        sn: String,
        board: String,
        build: Int,
        credential: DeviceCredential,
        onProgress: @escaping @Sendable (Int, Int) -> Void
    ) async throws -> Data
}

public extension WaterCloudSyncing {
    func downloadOTA(
        sn: String,
        board: String,
        build: Int,
        credential: DeviceCredential
    ) async throws -> Data {
        try await downloadOTA(
            sn: sn,
            board: board,
            build: build,
            credential: credential,
            onProgress: { _, _ in }
        )
    }
}

/// HTTPS client for Aliyun cloud state sync and signed `.waterota` retrieval.
/// Authenticates with a one-way SHA-256 token derived from the local device
/// credential so the raw QR pairing key never leaves the phone.
public final class WaterCloudClient: WaterCloudSyncing, @unchecked Sendable {
    public static let defaultBaseURL = URL(string: "https://api.silifield.com/petsoul-stage/v1")!

    private let baseURL: URL
    private let session: URLSession

    public init(
        baseURL: URL = WaterCloudClient.defaultBaseURL,
        session: URLSession? = nil
    ) {
        self.baseURL = baseURL
        if let session {
            self.session = session
        } else {
            let config = URLSessionConfiguration.ephemeral
            config.timeoutIntervalForRequest = 8
            config.timeoutIntervalForResource = 30
            config.waitsForConnectivity = false
            self.session = URLSession(configuration: config)
        }
    }

    public static func derivedReadToken(fromKeyHex keyHex: String) -> String {
        let input = Data("\(keyHex.lowercased()):cloud-read-v1".utf8)
        let digest = SHA256.hash(data: input)
        return digest.map { String(format: "%02x", $0) }.joined()
    }

    public func fetchState(
        sn: String,
        credential: DeviceCredential
    ) async throws -> WaterCloudSnapshot {
        let url = baseURL
            .appendingPathComponent("devices")
            .appendingPathComponent(sn)
            .appendingPathComponent("state")
        var request = URLRequest(url: url)
        request.httpMethod = "GET"
        request.setValue(
            "Bearer \(Self.derivedReadToken(fromKeyHex: credential.tokenHex))",
            forHTTPHeaderField: "Authorization"
        )
        let (data, response) = try await perform(request)
        guard response.statusCode == 200 else {
            throw response.statusCode == 401 ? WaterCloudError.unauthorized : WaterCloudError.invalidResponse
        }
        guard let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let deviceId = object["deviceId"] as? String
        else {
            throw WaterCloudError.invalidResponse
        }
        let online = (object["online"] as? Bool) ?? false
        let lastSeenUnix = (object["lastSeenAt"] as? NSNumber)?.doubleValue ?? 0
        let syncedUnix = (object["syncedAt"] as? NSNumber)?.doubleValue ?? Date().timeIntervalSince1970
        let fw = object["firmwareVersion"] as? String
        var decodedState: WaterLANState?
        if let stateObj = object["state"],
           !(stateObj is NSNull),
           let stateData = try? JSONSerialization.data(withJSONObject: stateObj)
        {
            decodedState = WaterLANState.decodeJSON(stateData)
        }
        return WaterCloudSnapshot(
            deviceId: deviceId,
            online: online,
            lastSeenAt: lastSeenUnix > 0 ? Date(timeIntervalSince1970: lastSeenUnix) : nil,
            syncedAt: Date(timeIntervalSince1970: syncedUnix),
            firmwareVersion: fw,
            state: decodedState
        )
    }

    public func fetchLatestOTA(
        sn: String,
        board: String,
        credential: DeviceCredential
    ) async throws -> WaterCloudOTARelease {
        var components = URLComponents(
            url: baseURL.appendingPathComponent("ota/latest"),
            resolvingAgainstBaseURL: false
        )
        components?.queryItems = [URLQueryItem(name: "board", value: board)]
        guard let url = components?.url else {
            throw WaterCloudError.invalidResponse
        }
        var request = URLRequest(url: url)
        request.httpMethod = "GET"
        request.setValue(
            "Bearer \(Self.derivedReadToken(fromKeyHex: credential.tokenHex))",
            forHTTPHeaderField: "Authorization"
        )
        request.setValue(sn, forHTTPHeaderField: "X-Device-SN")
        let (data, response) = try await perform(request)
        if response.statusCode == 404 {
            throw WaterCloudError.noRelease
        }
        if response.statusCode == 401 {
            throw WaterCloudError.unauthorized
        }
        guard response.statusCode == 200,
              let release = try? JSONDecoder().decode(WaterCloudOTARelease.self, from: data)
        else {
            throw WaterCloudError.invalidResponse
        }
        return release
    }

    public func downloadOTA(
        sn: String,
        board: String,
        build: Int,
        credential: DeviceCredential,
        onProgress: @escaping @Sendable (Int, Int) -> Void
    ) async throws -> Data {
        let url = baseURL
            .appendingPathComponent("ota/download")
            .appendingPathComponent(board)
            .appendingPathComponent(String(build))
        var request = URLRequest(url: url)
        request.httpMethod = "GET"
        request.timeoutInterval = 45
        request.setValue(
            "Bearer \(Self.derivedReadToken(fromKeyHex: credential.tokenHex))",
            forHTTPHeaderField: "Authorization"
        )
        request.setValue(sn, forHTTPHeaderField: "X-Device-SN")
        do {
            let (asyncBytes, rawResponse) = try await session.bytes(for: request)
            guard let response = rawResponse as? HTTPURLResponse else {
                throw WaterCloudError.invalidResponse
            }
            if response.statusCode == 404 {
                throw WaterCloudError.noRelease
            }
            if response.statusCode == 401 {
                throw WaterCloudError.unauthorized
            }
            guard response.statusCode == 200 else {
                throw WaterCloudError.invalidResponse
            }
            let expected = max(Int(response.expectedContentLength), 0)
            var data = Data()
            if expected > 0 {
                data.reserveCapacity(expected)
            }
            var buffer: [UInt8] = []
            buffer.reserveCapacity(16384)
            var lastReported = 0
            for try await byte in asyncBytes {
                buffer.append(byte)
                if buffer.count >= 16384 {
                    data.append(contentsOf: buffer)
                    buffer.removeAll(keepingCapacity: true)
                    if data.count - lastReported >= 32768 {
                        lastReported = data.count
                        onProgress(data.count, expected)
                    }
                }
            }
            if !buffer.isEmpty {
                data.append(contentsOf: buffer)
            }
            onProgress(data.count, max(expected, data.count))
            return data
        } catch let error as WaterCloudError {
            throw error
        } catch {
            throw WaterCloudError.unreachable
        }
    }

    private func perform(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        do {
            let (data, response) = try await session.data(for: request)
            guard let http = response as? HTTPURLResponse else {
                throw WaterCloudError.invalidResponse
            }
            return (data, http)
        } catch let error as WaterCloudError {
            throw error
        } catch {
            throw WaterCloudError.unreachable
        }
    }
}
