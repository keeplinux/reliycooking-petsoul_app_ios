import Capacitor
import CryptoKit
import Foundation
import Network
import Security

class WaterBridgeController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(WaterLAN())
    }
}

private extension Data {
    init?(hex: String) {
        let bytes = Array(hex.utf8)
        guard bytes.count.isMultiple(of: 2) else { return nil }
        self.init()
        for i in stride(from: 0, to: bytes.count, by: 2) {
            guard let value = UInt8(String(decoding: bytes[i...i+1], as: UTF8.self), radix: 16) else { return nil }
            append(value)
        }
    }
    var hex: String { map { String(format: "%02x", $0) }.joined() }
}

// 凭据只从已确认的配网会话写入。原生控制接口不向 Web 层返回密钥。
@objc(WaterLAN)
public class WaterLAN: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "WaterLAN"
    public let jsName = "WaterLAN"
    public let pluginMethods = ["remember", "forget", "request", "cancel"].compactMap {
        CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise)
    }

    private let queue = DispatchQueue(label: "com.pawlink.waterLAN")
    private var pending: [String: WaterExchange] = [:]

    private func query(_ call: CAPPluginCall) -> [String: Any]? {
        guard let account = call.getString("account"), !account.isEmpty, account.utf8.count <= 256,
              let sn = call.getString("sn"), sn.range(of: "^[A-Z0-9-]{4,32}$", options: .regularExpression) != nil else { return nil }
        return [kSecClass as String: kSecClassGenericPassword,
                kSecAttrService as String: "com.pawlink.water.local.v1",
                kSecAttrAccount as String: Data(SHA256.hash(data: Data(account.utf8))).hex + "." + sn]
    }

    @objc func remember(_ call: CAPPluginCall) {
        guard let selector = query(call), let host = call.getString("ip"), let ip = IPv4Address(host),
              let token = call.getString("token"), token.count == 64, let secret = Data(hex: token) else {
            return call.reject("无法保存设备凭据")
        }
        let bytes = [UInt8](ip.rawValue)
        guard bytes[0] == 10 || (bytes[0] == 172 && (16...31).contains(bytes[1])) ||
                (bytes[0] == 192 && bytes[1] == 168) else { return call.reject("设备地址不是局域网地址") }
        let attributes: [String: Any] = [
            kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly,
            kSecValueData as String: ip.rawValue + secret
        ]
        var code = SecItemUpdate(selector as CFDictionary, attributes as CFDictionary)
        let created = code == errSecItemNotFound
        if created {
            code = SecItemAdd(selector.merging(attributes) { _, new in new } as CFDictionary, nil)
        }
        guard code == errSecSuccess else { return call.reject("设备凭据保存失败") }
        call.resolve(["created": created])
    }

    @objc func forget(_ call: CAPPluginCall) {
        guard let selector = query(call) else { return call.reject("无效设备") }
        let code = SecItemDelete(selector as CFDictionary)
        guard code == errSecSuccess || code == errSecItemNotFound else { return call.reject("无法移除设备凭据") }
        call.resolve()
    }

    @objc func cancel(_ call: CAPPluginCall) {
        guard let id = call.getString("session") else { return call.reject("无效会话") }
        queue.async {
            self.pending[id]?.finish(nil)
            call.resolve()
        }
    }

    @objc func request(_ call: CAPPluginCall) {
        guard var selector = query(call), let sn = call.getString("sn"),
              let session = call.getString("session"), UUID(uuidString: session) != nil,
              let action = call.getObject("command"), let name = action["action"] as? String,
              ["status", "light", "pump", "drain", "flow", "exchange", "photoList", "photo", "sim"].contains(name)
        else { return call.reject("无效请求") }
        selector[kSecReturnData as String] = true
        queue.async {
            var value: CFTypeRef?
            guard SecItemCopyMatching(selector as CFDictionary, &value) == errSecSuccess,
                  let data = value as? Data, data.count == 36, let host = IPv4Address(Data(data.prefix(4))) else {
                return call.reject("请重新扫码配网，启用局域网控制", "NO_BINDING")
            }
            guard self.pending[session] == nil else { return call.reject("设备忙") }
            let job = WaterExchange(host: host, key: SymmetricKey(data: data.suffix(32)), sn: sn, queue: self.queue)
            self.pending[session] = job
            job.run(action) { response in
                self.pending[session] = nil
                guard let response else { return call.reject("未收到局域网设备的有效回执", "UNREACHABLE") }
                call.resolve(response)
            }
        }
    }
}

// 一条短连接只执行一次指令。不得自动重发控制指令，避免重复加水。
private final class WaterExchange {
    private let link: NWConnection
    private let key: SymmetricKey
    private let sn: String
    private let queue: DispatchQueue
    private let requestID = UUID().uuidString
    private var completion: (([String: Any]?) -> Void)?
    private var deadline: DispatchWorkItem?

    init(host: IPv4Address, key: SymmetricKey, sn: String, queue: DispatchQueue) {
        self.key = key
        self.sn = sn
        self.queue = queue
        let options = NWParameters.tcp
        options.requiredInterfaceType = .wifi
        // 局域网地址走直连，避免本机代理将连接重定向到回环接口。
        options.preferNoProxies = true
        self.link = NWConnection(host: .ipv4(host), port: 42831, using: options)
    }

    func finish(_ response: [String: Any]?) {
        guard let complete = completion else { return }
        completion = nil
        deadline?.cancel()
        link.stateUpdateHandler = nil
        link.cancel()
        complete(response)
    }

    func run(_ command: [String: Any], completion: @escaping ([String: Any]?) -> Void) {
        self.completion = completion
        let timeout = DispatchWorkItem { [weak self] in self?.finish(nil) }
        deadline = timeout
        queue.asyncAfter(deadline: .now() + 9, execute: timeout)
        link.stateUpdateHandler = { [weak self] state in
            if case .failed = state { self?.finish(nil) }
        }
        link.start(queue: queue)
        line(limit: 33) { [weak self] data in
            guard let self, self.completion != nil else { return }
            guard let challenge = String(data: data, encoding: .ascii), challenge.count == 32,
                  Data(hex: challenge) != nil else { return self.finish(nil) }
            let prefix = self.sn + ":" + challenge + ":lan-"
            do {
                var message = command
                message["requestId"] = self.requestID
                let plain = try JSONSerialization.data(withJSONObject: message)
                guard plain.count <= 512 else { return self.finish(nil) }
                let box = try AES.GCM.seal(plain, using: self.key, authenticating: Data((prefix + "control").utf8))
                let envelope: [String: Any] = ["v": 1, "nonce": Data(box.nonce).hex, "cipher": (box.ciphertext + box.tag).hex]
                var bytes = try JSONSerialization.data(withJSONObject: envelope)
                bytes.append(10)
                self.link.send(content: bytes, completion: .contentProcessed { [weak self] error in
                    guard let self, self.completion != nil else { return }
                    guard error == nil else { return self.finish(nil) }
                    self.line(limit: 8193) { [weak self] packet in
                        self?.verify(packet, aad: prefix + "state")
                    }
                })
            } catch { self.finish(nil) }
        }
    }

    private func line(_ buffer: Data = Data(), limit: Int, consume: @escaping (Data) -> Void) {
        link.receive(minimumIncompleteLength: 1, maximumLength: limit - buffer.count) { [weak self] data, _, done, error in
            guard let self, self.completion != nil else { return }
            guard let data, !data.isEmpty, error == nil else { return self.finish(nil) }
            let result = buffer + data
            if result.last == 10 { return consume(Data(result.dropLast())) }
            guard !done, result.count < limit else { return self.finish(nil) }
            self.line(result, limit: limit, consume: consume)
        }
    }

    private func verify(_ data: Data, aad: String) {
        do {
            guard let outer = try JSONSerialization.jsonObject(with: data) as? [String: Any],
                  outer["v"] as? Int == 1,
                  let iv = outer["nonce"] as? String, iv.count == 24, let nonce = Data(hex: iv),
                  let cipher = outer["cipher"] as? String, let bytes = Data(hex: cipher), bytes.count > 16
            else { return finish(nil) }
            let box = try AES.GCM.SealedBox(nonce: AES.GCM.Nonce(data: nonce),
                                            ciphertext: bytes.dropLast(16), tag: bytes.suffix(16))
            let plain = try AES.GCM.open(box, using: key, authenticating: Data(aad.utf8))
            guard let body = try JSONSerialization.jsonObject(with: plain) as? [String: Any],
                  body["v"] as? Int == 1, body["ack"] as? String == requestID else { return finish(nil) }
            finish(body)
        } catch { finish(nil) }
    }
}
