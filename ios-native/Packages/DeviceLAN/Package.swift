// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "DeviceLAN",
    platforms: [
        .iOS(.v16),
        .macOS(.v13),
    ],
    products: [
        .library(name: "DeviceLAN", targets: ["DeviceLAN"]),
    ],
    dependencies: [
        .package(path: "../DeviceProtocol"),
    ],
    targets: [
        .target(
            name: "DeviceLAN",
            dependencies: [
                .product(name: "DeviceProtocol", package: "DeviceProtocol"),
            ]
        ),
        .testTarget(
            name: "DeviceLANTests",
            dependencies: ["DeviceLAN"]
        ),
    ]
)
