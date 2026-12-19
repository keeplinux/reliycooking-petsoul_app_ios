import AVFoundation
import Combine
import Foundation
import SilifieldCore
import VisionKit

@MainActor
final class ScanModel: ObservableObject {
    enum CameraState: Equatable {
        case checking
        case ready
        case unsupported
        case denied
        case unavailable
    }

    @Published private(set) var cameraState: CameraState = .checking
    @Published var recognized: QrPayload?
    @Published private(set) var message: String?
    @Published var isScanning = true

    let expectedSN: String?
    private var messageTask: Task<Void, Never>?

    init(expectedSN: String? = nil) {
        self.expectedSN = expectedSN
    }

    func prepareCamera() async {
        guard DataScannerViewController.isSupported else {
            cameraState = .unsupported
            return
        }
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized:
            cameraState = DataScannerViewController.isAvailable ? .ready : .unavailable
        case .denied, .restricted:
            cameraState = .denied
        case .notDetermined:
            cameraState = .checking
            let granted = await withCheckedContinuation { continuation in
                AVCaptureDevice.requestAccess(for: .video) { granted in
                    continuation.resume(returning: granted)
                }
            }
            if granted {
                cameraState = DataScannerViewController.isAvailable ? .ready : .unavailable
            } else {
                cameraState = .denied
            }
        @unknown default:
            cameraState = .unavailable
        }
    }

    func refreshCameraState() {
        guard DataScannerViewController.isSupported else {
            cameraState = .unsupported
            return
        }
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized:
            cameraState = DataScannerViewController.isAvailable ? .ready : .unavailable
        case .denied, .restricted:
            cameraState = .denied
        case .notDetermined:
            break
        @unknown default:
            cameraState = .unavailable
        }
    }

    func markUnavailable() {
        cameraState = .unavailable
    }

    func accept(_ raw: String) {
        guard recognized == nil else { return }
        guard let payload = QrPayload.parse(raw) else {
            Haptics.error()
            show(message: "这不是本应用的设备二维码，请核对机身标签")
            return
        }
        if let expectedSN, payload.sn != expectedSN {
            Haptics.error()
            show(message: "当前仅配置设备 \(expectedSN)，如需新增设备请前往母舰")
            return
        }
        messageTask?.cancel()
        message = nil
        recognized = payload
        isScanning = false
        Haptics.success()
    }

    func handleImageData(_ data: Data) async {
        let raw = await Task.detached(priority: .userInitiated) {
            QRImageDecoder.decode(data: data)
        }.value
        guard let raw else {
            Haptics.error()
            show(message: "图片中没有可用的设备二维码")
            return
        }
        accept(raw)
    }

    func showInvalidImage() {
        Haptics.error()
        show(message: "无法读取所选图片，请重新选择")
    }

    func resumeScanning() {
        recognized = nil
        isScanning = true
    }

    private func show(message: String) {
        messageTask?.cancel()
        self.message = message
        messageTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(2.5))
            guard !Task.isCancelled else { return }
            self?.message = nil
        }
    }
}
