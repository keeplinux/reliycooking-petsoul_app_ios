import SwiftUI

@main
@MainActor
struct SilifieldApp: App {
    @StateObject private var app = AppModel()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(app)
                .preferredColorScheme(.light)
                .tint(SilifieldPalette.ink)
        }
    }
}
