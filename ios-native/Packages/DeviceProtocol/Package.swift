// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "DeviceProtocol",
    platforms: [
        .iOS(.v16),
        .macOS(.v13),
    ],
    products: [
        .library(name: "DeviceProtocol", targets: ["DeviceProtocol"]),
    ],
    targets: [
        .target(name: "DeviceProtocol"),
        .testTarget(
            name: "DeviceProtocolTests",
            dependencies: ["DeviceProtocol"],
            resources: [
                .copy("Fixtures"),
            ]
        ),
    ]
)
