import CryptoKit
import Foundation
import Network

struct WaterPackage {
    struct Header: Decodable {
        let v: Int
        let board: String
        let build: Int
        let size: Int
        let sha256: String
        let signature: String
    }

    let header: Header
    let manifest: Data
    let image: Data

    static func load(_ url: URL) throws -> WaterPackage {
        guard url.pathExtension.lowercased() == "waterota",
              let keyURL = Bundle.main.url(forResource: "ota-public", withExtension: "hex"),
              let key = Data(hex: try String(contentsOf: keyURL, encoding: .ascii)
                .trimmingCharacters(in: .whitespacesAndNewlines)), key.count == 65
        else { throw CocoaError(.fileReadCorruptFile) }
        let handle = try FileHandle(forReadingFrom: url)
        defer { try? handle.close() }
        // 只保留有上限的不可变快照，确认后不再通过外部路径读取。
        let limit = 1024 + 1 + 5_242_880
        guard try handle.seekToEnd() <= limit else { throw CocoaError(.fileReadTooLarge) }
        try handle.seek(toOffset: 0)
        return try WaterPackage(bytes: handle.read(upToCount: limit + 1) ?? Data(), key: key)
    }

    init(bytes: Data, key: Data) throws {
        let invalid = CocoaError(.fileReadCorruptFile)
        guard let end = bytes.prefix(1025).firstIndex(of: 10),
              bytes[..<end].allSatisfy({ $0 < 128 }) else { throw invalid }
        manifest = Data(bytes[..<end])
        // 六个必填字段的值均不含冒号。与固件一致，拒绝重复键、附加字段和非整数写法。
        guard manifest.filter({ $0 == 58 }).count == 6,
              let fields = try JSONSerialization.jsonObject(with: manifest) as? [String: Any],
              fields.count == 6,
              ["v", "build", "size"].allSatisfy({ name in
                  guard let value = fields[name] as? NSNumber else { return false }
                  return !CFNumberIsFloatType(value)
              }) else { throw invalid }
        header = try JSONDecoder().decode(Header.self, from: manifest)
        guard header.v == 1, header.board == "water-s3-16-v1",
              (1...2_147_483_647).contains(header.build), (1...5_242_880).contains(header.size),
              bytes.count == end + 1 + header.size,
              header.signature.utf8.count <= 144, header.signature == header.signature.lowercased(),
              let der = Data(hex: header.signature) else { throw invalid }
        image = Data(bytes.dropFirst(end + 1))
        guard Data(SHA256.hash(data: image)).hex == header.sha256 else { throw invalid }
        let signed = "WATER-OTA-1\n\(header.board)\n\(header.build)\n\(header.size)\n\(header.sha256)\n"
        let verifier = try P256.Signing.PublicKey(x963Representation: key)
        let signature = try P256.Signing.ECDSASignature(derRepresentation: der)
        guard verifier.isValidSignature(signature, for: Data(signed.utf8)) else { throw invalid }
    }
}

// 所有网络回调都在 WaterLAN 串行队列上执行。每次只允许一帧在途，断线不重发。
final class WaterOTA {
    private struct Reply: Decodable {
        let ok: Bool
        let offset: Int?
        let error: String?
    }

    private let link: NWConnection
    private let queue: DispatchQueue
    private let key: SymmetricKey
    private let sn: String
    private let package: WaterPackage
    private let progress: (Int) -> Void
    private var completion: ((String?) -> Void)?
    private var timer: DispatchSourceTimer?
    private var prefix = ""
    private var sequence = 0
    private var committing = false

    init(host: IPv4Address, key: SymmetricKey, sn: String, queue: DispatchQueue,
         package: WaterPackage, progress: @escaping (Int) -> Void) {
        self.key = key
        self.sn = sn
        self.queue = queue
        self.package = package
        self.progress = progress
        link = NWConnection(host: .ipv4(host), port: 42832, using: waterLANParameters())
    }

    func run(_ completion: @escaping (String?) -> Void) {
        self.completion = completion
        let deadline = DispatchSource.makeTimerSource(queue: queue)
        deadline.setEventHandler { [weak self] in self?.interrupt() }
        deadline.schedule(deadline: .now() + 12)
        timer = deadline
        deadline.resume()
        link.stateUpdateHandler = { [weak self] state in
            if case .failed = state { self?.interrupt() }
        }
        link.start(queue: queue)
        read(33) { [weak self] packet in
            guard let self else { return }
            guard packet.last == 10, packet.dropLast().allSatisfy({
                (48...57).contains($0) || (97...102).contains($0)
            }) else { return self.interrupt() }
            self.prefix = self.sn + ":" + String(decoding: packet.dropLast(), as: UTF8.self) + ":ota-"
            self.send(self.package.manifest, expected: 0)
        }
    }

    func interrupt(_ reason: String = "UNREACHABLE") {
        finish(committing ? "COMMIT_UNKNOWN" : reason)
    }

    private func finish(_ error: String?) {
        guard let complete = completion else { return }
        completion = nil
        timer?.cancel()
        link.stateUpdateHandler = nil
        link.cancel()
        complete(error)
    }

    private func read(_ count: Int, consume: @escaping (Data) -> Void) {
        link.receive(minimumIncompleteLength: count, maximumLength: count) { [weak self] bytes, _, _, error in
            guard let self, self.completion != nil else { return }
            guard error == nil, let bytes, bytes.count == count else { return self.interrupt() }
            consume(bytes)
        }
    }

    private func send(_ content: Data, expected: Int) {
        timer?.schedule(deadline: .now() + 30)
        let aad = Data("\(prefix)in:\(sequence)".utf8)
        guard let box = try? AES.GCM.seal(content, using: key, authenticating: aad).combined else {
            return interrupt()
        }
        var length = UInt32(box.count).bigEndian
        let frame = withUnsafeBytes(of: &length) { Data($0) } + box
        link.send(content: frame, completion: .contentProcessed { [weak self] error in
            guard let self, self.completion != nil else { return }
            guard error == nil else { return self.interrupt() }
            self.read(4) { [weak self] bytes in
                let size = bytes.reduce(0) { $0 * 256 + Int($1) }
                guard (29...1024).contains(size) else { self?.interrupt(); return }
                self?.read(size) { [weak self] in self?.verify($0, expected: expected) }
            }
        })
    }

    private func verify(_ packet: Data, expected: Int) {
        let aad = Data("\(prefix)out:\(sequence)".utf8)
        guard let box = try? AES.GCM.SealedBox(combined: packet),
              let plain = try? AES.GCM.open(box, using: key, authenticating: aad),
              let reply = try? JSONDecoder().decode(Reply.self, from: plain)
        else { return interrupt() }
        if !reply.ok {
            guard let code = reply.error, ["BUSY", "INVALID", "VERSION", "WRITE", "VERIFY", "UNAVAILABLE"].contains(code)
            else { return interrupt() }
            return finish(code)
        }
        guard reply.offset == expected else { return interrupt() }
        if committing { return finish(nil) }
        sequence += 1
        progress(expected)
        if expected == package.image.count {
            committing = true
            send(Data("COMMIT".utf8), expected: expected)
        } else {
            let end = min(expected + 4096, package.image.count)
            send(package.image[expected..<end], expected: end)
        }
    }
}
