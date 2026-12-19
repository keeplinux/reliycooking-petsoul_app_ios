import SwiftUI
import SilifieldCore

struct HomeView: View {
    @EnvironmentObject private var app: AppModel
    @State private var selectedNpc: PlanetNpcCompanion?

    var body: some View {
        let webSeed = PlanetWebSeed(
            account: app.account ?? .localDemo,
            devices: app.devices,
            cats: app.cats,
            deviceLastSeen: app.deviceLastSeen,
            deviceFlow: app.deviceFlow
        )
        ZStack {
            PlanetSceneView(
                seed: webSeed,
                isActive: app.path.isEmpty,
                locateRequest: app.pendingPlanetLocate
            ) { target in
                switch target {
                case let .pet(id):
                    if app.cat(forID: id) != nil {
                        app.showCatStudio(id)
                    } else if let npc = PlanetCompanionCatalog.companion(forID: id) {
                        Haptics.selection()
                        selectedNpc = npc
                    }
                case .newPet:
                    app.showCatStudio()
                case let .device(webID):
                    let sn = webID.hasPrefix("dev-")
                        ? String(webID.dropFirst(4))
                        : webID
                    app.showDeviceControl(sn: sn)
                }
            }
                .ignoresSafeArea()

            VStack(spacing: 0) {
                LinearGradient(
                    colors: [Color.black.opacity(0.40), .clear],
                    startPoint: .top,
                    endPoint: .bottom
                )
                .frame(height: 110)

                Spacer(minLength: 0)

                LinearGradient(
                    colors: [.clear, Color.black.opacity(0.50)],
                    startPoint: .top,
                    endPoint: .bottom
                )
                .frame(height: 130)
            }
            .ignoresSafeArea()
            .allowsHitTesting(false)

            VStack(spacing: 0) {
                topBar
                    .padding(.horizontal, 16)
                    .padding(.top, 6)
                    .padding(.bottom, 10)

                Spacer(minLength: 0)

                bottomBar
            }
        }
        .background(SilifieldPalette.deepGreen)
        .toolbar(.hidden, for: .navigationBar)
        .sheet(item: $selectedNpc) { npc in
            PlanetCompanionDetailSheet(
                companion: npc,
                onLocate: {
                    app.locateOnPlanet(kind: "pet", id: npc.id)
                },
                onAdoptRealCat: {
                    app.showCatStudio()
                }
            )
        }
    }

    private var topBar: some View {
        HStack(spacing: 8) {
            BrandMark(tone: .gold, height: 22)

            Text("硅宠场域")
                .font(SilifieldTypography.body(14, weight: .semibold))
                .foregroundStyle(.white)
                .shadow(color: .black.opacity(0.70), radius: 6, x: 0, y: 1)

            Spacer(minLength: 8)
        }
    }

    private var bottomBar: some View {
        HStack(spacing: 0) {
            HomeNavButton(
                title: "探针",
                systemImage: "dot.radiowaves.left.and.right"
            ) {
                Haptics.selection()
                app.showProbe()
            }
            .accessibilityIdentifier("home.probe")

            HomeNavButton(
                title: "母舰",
                systemImage: "globe"
            ) {
                Haptics.selection()
                app.showMothership()
            }
            .accessibilityIdentifier("home.mothership")
        }
        .padding(.bottom, 6)
    }
}

private struct HomeNavButton: View {
    let title: String
    let systemImage: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(spacing: 6) {
                Image(systemName: systemImage)
                    .font(.system(size: 20, weight: .regular))
                Text(title)
                    .font(SilifieldTypography.body(14, weight: .medium))
            }
            .foregroundStyle(.white)
            .shadow(color: .black.opacity(0.45), radius: 4, x: 0, y: 1)
            .frame(maxWidth: .infinity, minHeight: 62)
            .padding(.vertical, 8)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}
