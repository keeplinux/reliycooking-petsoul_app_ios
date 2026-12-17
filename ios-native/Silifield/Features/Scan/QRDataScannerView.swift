import SwiftUI
import VisionKit

struct QRDataScannerView: UIViewControllerRepresentable {
    let isScanning: Bool
    let onCode: @MainActor (String) -> Void
    let onUnavailable: @MainActor () -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(onCode: onCode, onUnavailable: onUnavailable)
    }

    func makeUIViewController(context: Context) -> QRScannerHostController {
        let scanner = DataScannerViewController(
            recognizedDataTypes: [.barcode(symbologies: [.qr])],
            qualityLevel: .balanced,
            recognizesMultipleItems: false,
            isHighFrameRateTrackingEnabled: false,
            isPinchToZoomEnabled: true,
            isGuidanceEnabled: false,
            isHighlightingEnabled: true
        )
        scanner.delegate = context.coordinator
        return QRScannerHostController(scanner: scanner)
    }

    func updateUIViewController(_ controller: QRScannerHostController, context: Context) {
        context.coordinator.onCode = onCode
        context.coordinator.onUnavailable = onUnavailable
        controller.setScanning(isScanning)
    }

    static func dismantleUIViewController(_ controller: QRScannerHostController, coordinator: Coordinator) {
        controller.stop()
    }

    @MainActor
    final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        var onCode: @MainActor (String) -> Void
        var onUnavailable: @MainActor () -> Void

        init(
            onCode: @escaping @MainActor (String) -> Void,
            onUnavailable: @escaping @MainActor () -> Void
        ) {
            self.onCode = onCode
            self.onUnavailable = onUnavailable
        }

        func dataScanner(
            _ dataScanner: DataScannerViewController,
            didAdd addedItems: [RecognizedItem],
            allItems: [RecognizedItem]
        ) {
            for item in addedItems {
                if case let .barcode(barcode) = item,
                   let code = barcode.payloadStringValue
                {
                    onCode(code)
                }
            }
        }

        func dataScanner(
            _ dataScanner: DataScannerViewController,
            didTapOn item: RecognizedItem
        ) {
            if case let .barcode(barcode) = item,
               let code = barcode.payloadStringValue
            {
                onCode(code)
            }
        }

        func dataScanner(
            _ dataScanner: DataScannerViewController,
            becameUnavailableWithError error: DataScannerViewController.ScanningUnavailable
        ) {
            onUnavailable()
        }
    }
}

final class QRScannerHostController: UIViewController {
    private let scanner: DataScannerViewController
    private var wantsScanning = true

    init(scanner: DataScannerViewController) {
        self.scanner = scanner
        super.init(nibName: nil, bundle: nil)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) is unavailable")
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        addChild(scanner)
        scanner.view.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(scanner.view)
        NSLayoutConstraint.activate([
            scanner.view.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            scanner.view.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            scanner.view.topAnchor.constraint(equalTo: view.topAnchor),
            scanner.view.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])
        scanner.didMove(toParent: self)
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        if wantsScanning, !scanner.isScanning {
            try? scanner.startScanning()
        }
    }

    override func viewWillDisappear(_ animated: Bool) {
        if scanner.isScanning {
            scanner.stopScanning()
        }
        super.viewWillDisappear(animated)
    }

    func setScanning(_ enabled: Bool) {
        wantsScanning = enabled
        guard isViewLoaded, view.window != nil else { return }
        if enabled {
            if !scanner.isScanning {
                try? scanner.startScanning()
            }
        } else if scanner.isScanning {
            scanner.stopScanning()
        }
    }

    func stop() {
        if scanner.isScanning {
            scanner.stopScanning()
        }
        scanner.delegate = nil
    }
}
