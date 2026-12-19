import SilifieldCore
import SwiftUI

/// Full-screen 1:1 3D Cat Studio route (`猫咪捏脸` -> `毛色工坊`) matching silifield:
/// directly opens the rotatable 3D cat stage with 3 body types, 13 breeds,
/// 7-section sculpting, local fur grooming, and 256-color hand-painting.
struct CatStudioView: View {
    @EnvironmentObject private var app: AppModel
    @Environment(\.dismiss) private var dismiss
    let catID: String?

    @State private var didDismiss = false

    init(catID: String?) {
        self.catID = catID
    }

    var body: some View {
        let webSeed = PlanetWebSeed(
            account: app.account ?? .localDemo,
            devices: app.devices,
            cats: app.cats,
            deviceLastSeen: app.deviceLastSeen,
            deviceFlow: app.deviceFlow
        )
        NativeCatStudioSheet(
            seed: webSeed,
            catID: catID,
            onSave: { payload in
                let resolvedGender: CatGender = payload.gender == "female" ? .female : .male
                _ = app.saveStudioCat(
                    existingID: catID,
                    name: payload.name,
                    gender: resolvedGender,
                    breedName: payload.breed,
                    coatJSON: payload.coatJSON,
                    avatarPNGData: payload.avatarPNGData
                )
                Haptics.success()
                dismissOnce()
            },
            onClose: {
                dismissOnce()
            }
        )
        .toolbar(.hidden, for: .navigationBar)
        .navigationBarBackButtonHidden(true)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("catStudio.screen")
    }

    private func dismissOnce() {
        guard !didDismiss else { return }
        didDismiss = true
        dismiss()
    }
}
