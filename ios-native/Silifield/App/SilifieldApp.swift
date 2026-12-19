import SwiftUI
import UIKit

@main
@MainActor
struct SilifieldApp: App {
    @StateObject private var app = AppModel()

    init() {
        let ink = UIColor(red: 0.165, green: 0.106, blue: 0.067, alpha: 1)
        let nav = UINavigationBar.appearance()
        if let inlineFont = UIFont(name: SilifieldTypography.fontName, size: 17) {
            nav.titleTextAttributes = [.font: inlineFont, .foregroundColor: ink]
        }
        if let largeFont = UIFont(name: SilifieldTypography.fontName, size: 32) {
            nav.largeTitleTextAttributes = [.font: largeFont, .foregroundColor: ink]
        }
        if let barFont = UIFont(name: SilifieldTypography.fontName, size: 15) {
            UIBarButtonItem.appearance().setTitleTextAttributes(
                [.font: barFont, .foregroundColor: ink],
                for: .normal
            )
        }
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(app)
                .tint(SilifieldPalette.ink)
                .environment(\.font, SilifieldTypography.body(15))
        }
    }
}
