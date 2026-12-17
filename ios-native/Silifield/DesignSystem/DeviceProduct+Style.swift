import SilifieldCore
import SwiftUI

extension DeviceProduct {
    var symbolName: String {
        switch self {
        case .smartWater: "drop.fill"
        case .smartFeeder: "fork.knife"
        case .autoLitter: "sparkles"
        case .petCamera: "video.fill"
        case .petTracker: "location.fill"
        }
    }

    var tintColor: Color {
        switch self {
        case .smartWater: Color(hex: 0x3D7C9A)
        case .smartFeeder: Color(hex: 0x9A6A2D)
        case .autoLitter: Color(hex: 0x4D6855)
        case .petCamera: Color(hex: 0x46536B)
        case .petTracker: Color(hex: 0x9B5B3A)
        }
    }

    var tintColors: [Color] {
        switch self {
        case .smartWater: [Color(hex: 0xDCEAF1), Color(hex: 0xB8D4E0)]
        case .smartFeeder: [Color(hex: 0xF6E9D4), Color(hex: 0xEAD4B1)]
        case .autoLitter: [Color(hex: 0xE3ECDF), Color(hex: 0xC8D9C5)]
        case .petCamera: [Color(hex: 0xDEE4EE), Color(hex: 0xC0CADB)]
        case .petTracker: [Color(hex: 0xF2E3D8), Color(hex: 0xE4C9B7)]
        }
    }
}
