import Foundation
import Network
import UniformTypeIdentifiers

enum PlanetWebServerError: LocalizedError, Sendable {
    case missingAssets
    case listener(String)
    case unavailable

    var errorDescription: String? {
        switch self {
        case .missingAssets:
            "找不到 Web 3D 资源包"
        case let .listener(message):
            "本地 Web 资源服务启动失败：\(message)"
        case .unavailable:
            "本地 Web 资源服务已停止"
        }
    }
}

/// Serves the bundled WebPlanet folder over loopback HTTP. The WebView needs a
/// normal HTTP origin so its modules, fetch calls and localStorage work; native
/// pages, device protocols and state remain in Swift.
final class PlanetWebServer: @unchecked Sendable {
    static let shared = PlanetWebServer()

    private let queue = DispatchQueue(label: "com.pawlink.silifield.planet-web")
    private let rootURL: URL?
    private var listener: NWListener?
    private var readyURL: URL?
    private var failure: PlanetWebServerError?
    private var waiters: [CheckedContinuation<URL, Error>] = []
    private var started = false

    private init() {
        rootURL = Bundle.main.url(forResource: "WebPlanet", withExtension: nil)?
            .standardizedFileURL
    }

    func start() async throws -> URL {
        try await withCheckedThrowingContinuation { continuation in
            queue.async { [weak self] in
                guard let self else {
                    continuation.resume(throwing: PlanetWebServerError.unavailable)
                    return
                }
                if let readyURL = self.readyURL {
                    continuation.resume(returning: readyURL)
                    return
                }
                if let failure = self.failure {
                    continuation.resume(throwing: failure)
                    return
                }
                self.waiters.append(continuation)
                self.beginIfNeeded()
            }
        }
    }

    private func beginIfNeeded() {
        guard !started else { return }
        started = true
        guard let rootURL else {
            fail(.missingAssets)
            return
        }

        let parameters = NWParameters.tcp
        parameters.requiredLocalEndpoint = .hostPort(
            host: NWEndpoint.Host("127.0.0.1"),
            port: .any
        )
        let listener: NWListener
        do {
            listener = try NWListener(using: parameters, on: .any)
        } catch {
            fail(.listener(error.localizedDescription))
            return
        }
        self.listener = listener
        listener.stateUpdateHandler = { [weak self] state in
            self?.queue.async { [weak self] in
                self?.handleListenerState(state)
            }
        }
        listener.newConnectionHandler = { [weak self] connection in
            guard let self else {
                connection.cancel()
                return
            }
            self.queue.async { [weak self] in
                self?.accept(connection)
            }
        }
        listener.start(queue: queue)
    }

    private func handleListenerState(_ state: NWListener.State) {
        switch state {
        case .ready:
            guard let port = listener?.port,
                  let url = URL(
                      string: "http://127.0.0.1:\(port.rawValue)/index.html"
                  )
            else {
                fail(.listener("无法取得监听端口"))
                return
            }
            readyURL = url
            let pending = waiters
            waiters.removeAll()
            for waiter in pending {
                waiter.resume(returning: url)
            }
        case let .failed(error):
            fail(.listener(error.localizedDescription))
        case .cancelled:
            fail(.unavailable)
        default:
            break
        }
    }

    private func fail(_ error: PlanetWebServerError) {
        failure = error
        let pending = waiters
        waiters.removeAll()
        for waiter in pending {
            waiter.resume(throwing: error)
        }
    }

    private func accept(_ connection: NWConnection) {
        connection.start(queue: queue)
        receiveHeader(on: connection, accumulated: Data())
    }

    private func receiveHeader(
        on connection: NWConnection,
        accumulated: Data
    ) {
        connection.receive(
            minimumIncompleteLength: 1,
            maximumLength: 16_384
        ) { [weak self] data, _, isComplete, error in
            guard let self else {
                connection.cancel()
                return
            }
            var buffer = accumulated
            if let data {
                buffer.append(data)
            }
            if let terminator = buffer.range(of: Data("\r\n\r\n".utf8)) {
                self.respond(
                    to: Data(buffer[..<terminator.lowerBound]),
                    on: connection
                )
                return
            }
            if error != nil || isComplete || buffer.count > 64 * 1024 {
                connection.cancel()
                return
            }
            self.receiveHeader(on: connection, accumulated: buffer)
        }
    }

    private func respond(to header: Data, on connection: NWConnection) {
        let text = String(decoding: header, as: UTF8.self)
        guard let requestLine = text.split(separator: "\r\n").first else {
            send(status: "400 Bad Request", body: Data(), on: connection)
            return
        }
        let parts = requestLine.split(separator: " ")
        guard parts.count >= 2 else {
            send(status: "400 Bad Request", body: Data(), on: connection)
            return
        }
        let method = String(parts[0])
        guard method == "GET" || method == "HEAD" else {
            send(status: "405 Method Not Allowed", body: Data(), on: connection)
            return
        }
        let rawTarget = String(parts[1])
        let rawPath = rawTarget.split(separator: "?", maxSplits: 1).first ?? "/"
        guard let decoded = String(rawPath).removingPercentEncoding else {
            send(status: "400 Bad Request", body: Data(), on: connection)
            return
        }
        let relative = decoded
            .trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        let selected = relative.isEmpty ? "index.html" : relative
        guard let rootURL else {
            send(status: "500 Internal Server Error", body: Data(), on: connection)
            return
        }
        let fileURL = rootURL
            .appendingPathComponent(selected)
            .standardizedFileURL
        guard fileURL.path.hasPrefix(rootURL.path + "/") else {
            send(status: "404 Not Found", body: Data(), on: connection)
            return
        }
        guard let data = try? Data(contentsOf: fileURL, options: .mappedIfSafe) else {
            send(status: "404 Not Found", body: Data(), on: connection)
            return
        }
        let mime = UTType(filenameExtension: fileURL.pathExtension)?
            .preferredMIMEType ?? "application/octet-stream"
        let headers = [
            "HTTP/1.1 200 OK",
            "Content-Type: \(mime)",
            "Content-Length: \(data.count)",
            "Cache-Control: no-store",
            "Connection: close",
            "",
            "",
        ].joined(separator: "\r\n")
        var response = Data(headers.utf8)
        if method != "HEAD" {
            response.append(data)
        }
        connection.send(content: response, completion: .contentProcessed { _ in
            connection.cancel()
        })
    }

    private func send(status: String, body: Data, on connection: NWConnection) {
        let headers = [
            "HTTP/1.1 \(status)",
            "Content-Type: text/plain; charset=utf-8",
            "Content-Length: \(body.count)",
            "Connection: close",
            "",
            "",
        ].joined(separator: "\r\n")
        var response = Data(headers.utf8)
        response.append(body)
        connection.send(content: response, completion: .contentProcessed { _ in
            connection.cancel()
        })
    }
}
