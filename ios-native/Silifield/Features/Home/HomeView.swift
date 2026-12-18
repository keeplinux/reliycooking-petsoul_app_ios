import SwiftUI
import SilifieldCore

struct HomeView: View {
    @EnvironmentObject private var app: AppModel

    var body: some View {
        let webSeed = PlanetWebSeed(
            account: app.account ?? .localDemo,
            devices: app.devices,
            cats: app.cats,
            deviceLastSeen: app.deviceLastSeen,
            deviceFlow: app.deviceFlow
        )
        ZStack {
            PlanetSceneView(seed: webSeed, isActive: app.path.isEmpty) { target in
                switch target {
                case let .pet(id):
                    guard app.cat(forID: id) != nil else { return }
                    app.showCatStudio(id)
                case .newPet:
                    app.showCatStudio()
                case let .device(webID):
                    let sn = webID.hasPrefix("dev-")
                        ? String(webID.dropFirst(4))
                        : webID
                    app.showDeviceControl(sn: sn)
                }
            }
                .id(webSeed)
                .ignoresSafeArea()

            VStack(spacing: 0) {
                LinearGradient(
                    colors: [Color.black.opacity(0.58), .clear],
                    startPoint: .top,
                    endPoint: .bottom
                )
                .frame(height: 190)

                Spacer(minLength: 0)

                LinearGradient(
                    colors: [.clear, Color.black.opacity(0.52)],
                    startPoint: .top,
                    endPoint: .bottom
                )
                .frame(height: 210)
            }
            .ignoresSafeArea()
            .allowsHitTesting(false)

            VStack(spacing: 0) {
                topBar

                Spacer(minLength: 0)

                bottomBar
            }
            .padding(.horizontal, 18)
            .padding(.top, 6)
            .padding(.bottom, 8)
        }
        .background(SilifieldPalette.deepGreen)
        .toolbar(.hidden, for: .navigationBar)
    }

    private var topBar: some View {
        HStack(spacing: 12) {
            BrandMark(tone: .gold, height: 25)

            Text("硅宠场域")
                .font(SilifieldTypography.body(15, weight: .semibold))
                .foregroundStyle(.white)
                .shadow(color: .black.opacity(0.35), radius: 6, x: 0, y: 2)

            Spacer(minLength: 8)

            Button {
                Haptics.selection()
                app.showScan()
            } label: {
                Label("扫码", systemImage: "qrcode.viewfinder")
            }
            .buttonStyle(SoftGlassButtonStyle())
            .accessibilityIdentifier("home.scan")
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

            Rectangle()
                .fill(Color.white.opacity(0.14))
                .frame(width: 1, height: 42)

            HomeNavButton(
                title: "母舰",
                systemImage: "globe.asia.australia.fill"
            ) {
                Haptics.selection()
                app.showMothership()
            }
            .accessibilityIdentifier("home.mothership")
        }
        .background {
            RoundedRectangle(cornerRadius: 30, style: .continuous)
                .fill(.ultraThinMaterial)
                .overlay {
                    RoundedRectangle(cornerRadius: 30, style: .continuous)
                        .fill(Color.black.opacity(0.22))
                }
                .overlay {
                    RoundedRectangle(cornerRadius: 30, style: .continuous)
                        .strokeBorder(Color.white.opacity(0.18), lineWidth: 1)
                }
        }
    }
}

private struct HomeNavButton: View {
    let title: String
    let systemImage: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 10) {
                Image(systemName: systemImage)
                    .font(.system(size: 19, weight: .medium))
                Text(title)
                    .font(SilifieldTypography.body(15, weight: .semibold))
            }
            .foregroundStyle(.white)
            .frame(maxWidth: .infinity, minHeight: 68)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}
