// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "SilifieldCore",
    platforms: [
        .iOS(.v16),
        .macOS(.v13),
    ],
    products: [
        .library(name: "SilifieldCore", targets: ["SilifieldCore"]),
    ],
    targets: [
        .target(name: "SilifieldCore"),
        .testTarget(
            name: "SilifieldCoreTests",
            dependencies: ["SilifieldCore"]
        ),
    ]
)
