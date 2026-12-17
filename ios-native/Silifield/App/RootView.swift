import SwiftUI

struct RootView: View {
    @EnvironmentObject private var app: AppModel

    var body: some View {
        Group {
            if app.account == nil {
                WelcomeView()
            } else {
                NavigationStack(path: $app.path) {
                    HomeView()
                        .navigationDestination(for: AppRoute.self) { route in
                            destination(for: route)
                        }
                }
            }
        }
        .preferredColorScheme(preferredColorScheme)
    }

    private var preferredColorScheme: ColorScheme {
        guard app.account != nil else { return .light }
        switch app.path.last {
        case .none, .some(.scan):
            return .dark
        case .some(.mothership), .some(.probe):
            return .light
        }
    }

    @ViewBuilder
    private func destination(for route: AppRoute) -> some View {
        switch route {
        case .mothership:
            MothershipView()
        case .probe:
            ProbeView()
        case .scan:
            ScanView()
        }
    }
}
