// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "DeviceLink",
    platforms: [
        .iOS(.v16),
        .macOS(.v13),
    ],
    products: [
        .library(name: "DeviceLink", targets: ["DeviceLink"]),
    ],
    dependencies: [
        .package(path: "../SilifieldCore"),
        .package(path: "../DeviceProtocol"),
    ],
    targets: [
        .target(
            name: "DeviceLink",
            dependencies: [
                .product(name: "SilifieldCore", package: "SilifieldCore"),
                .product(name: "DeviceProtocol", package: "DeviceProtocol"),
            ]
        ),
        .testTarget(
            name: "DeviceLinkTests",
            dependencies: ["DeviceLink"]
        ),
    ]
)
