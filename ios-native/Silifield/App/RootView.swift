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
        case .none, .some(.scan(_)):
            return .dark
        case .some(.mothership), .some(.probe), .some(.provision), .some(.deviceControl),
             .some(.catStudio):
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
        case .scan(let expectedSN):
            ScanView(expectedSN: expectedSN)
        case .provision:
            if let payload = app.pendingProvisioningPayload {
                let existing = app.device(forSN: payload.sn)
                ProvisioningView(
                    payload: payload,
                    previousSSID: existing?.wifiSsid,
                    wasBoundBefore: existing != nil
                ) { result, rssi in
                    app.recordProvisionedDevice(
                        payload: payload,
                        result: result,
                        rssi: rssi
                    )
                }
            } else {
                MissingProvisioningView()
            }
        case .deviceControl(let sn):
            WaterControlRouteView(sn: sn)
        case .catStudio(let catID):
            CatStudioView(catID: catID)
        }
    }
}
