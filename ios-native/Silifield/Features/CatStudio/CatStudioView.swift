import SilifieldCore
import SwiftUI

struct CatStudioView: View {
    @EnvironmentObject private var app: AppModel
    @Environment(\.dismiss) private var dismiss
    let catID: String?

    @State private var name = ""
    @State private var gender: CatGender = .male
    @State private var coat: CatCoat = .milk
    @State private var loaded = false
    @State private var confirmRemove = false
    @FocusState private var nameFocused: Bool

    init(catID: String?) {
        self.catID = catID
    }

    private var editing: CatProfile? {
        catID.flatMap { app.cat(forID: $0) }
    }

    private var isEditing: Bool { catID != nil }

    private var editingMissing: Bool {
        isEditing && editing == nil
    }

    private var displayName: String {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? "你的新伙伴" : trimmed
    }

    private var canSubmit: Bool {
        !editingMissing && CatProfile.normalizedName(name) != nil
    }

    private var limitedName: Binding<String> {
        Binding(
            get: { name },
            set: { name = String($0.prefix(CatProfile.maximumNameLength)) }
        )
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                if editingMissing {
                    missingView
                } else {
                    previewCard
                    nameSection
                    genderSection
                    coatSection
                    if isEditing {
                        removeSection
                    }
                    Text("猫咪档案只保存在这台手机上，不会上传或跨设备同步。")
                        .font(SilifieldTypography.caption(11))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                        .padding(.horizontal, 4)
                }
            }
            .padding(.horizontal, 20)
            .padding(.top, 8)
            .padding(.bottom, 36)
        }
        .background(SilifieldBackground())
        .navigationTitle(isEditing ? "猫咪档案" : "迎接新伙伴")
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(SilifieldPalette.canvas, for: .navigationBar)
        .toolbarBackground(.visible, for: .navigationBar)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button("保存") {
                    save()
                }
                .font(SilifieldTypography.body(14, weight: .semibold))
                .foregroundStyle(SilifieldPalette.ink)
                .disabled(!canSubmit)
                .opacity(canSubmit ? 1 : 0.4)
                .accessibilityIdentifier("catStudio.save")
            }
        }
        .onAppear { loadIfNeeded() }
        .scrollDismissesKeyboard(.interactively)
        .confirmationDialog(
            "移除这只猫咪？",
            isPresented: $confirmRemove,
            titleVisibility: .visible
        ) {
            Button("移除", role: .destructive) {
                guard let catID else { return }
                app.removeCat(id: catID)
                Haptics.success()
                dismiss()
            }
            Button("取消", role: .cancel) {}
        } message: {
            Text("只会删除这台手机上的猫咪档案，不能撤销。")
        }
    }

    private var previewCard: some View {
        InsetCard {
            VStack(spacing: 12) {
                CatAvatarTile(coat: coat, size: 146)
                Text(displayName)
                    .font(SilifieldTypography.title(22))
                    .foregroundStyle(SilifieldPalette.ink)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                    .accessibilityIdentifier("catStudio.preview.name")
                Text("\(coat.displayName) · \(gender.displayName)")
                    .font(SilifieldTypography.caption(12, weight: .medium))
                    .foregroundStyle(SilifieldPalette.inkMuted)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 4)
        }
    }

    private var nameSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionLabel(title: "名字", systemImage: "pencil")
            HStack(spacing: 10) {
                TextField("给伙伴起个名字", text: limitedName)
                    .font(SilifieldTypography.body(16, weight: .semibold))
                    .foregroundStyle(SilifieldPalette.ink)
                    .focused($nameFocused)
                    .submitLabel(.done)
                    .onSubmit { nameFocused = false }
                    .autocorrectionDisabled()
                    .accessibilityIdentifier("catStudio.name")
                Text("\(name.count)/\(CatProfile.maximumNameLength)")
                    .font(SilifieldTypography.mono(10))
                    .foregroundStyle(SilifieldPalette.inkMuted)
            }
            .padding(.horizontal, 14)
            .frame(minHeight: 50)
            .background {
                RoundedRectangle(cornerRadius: 15, style: .continuous)
                    .fill(Color.white.opacity(0.58))
                    .overlay {
                        RoundedRectangle(cornerRadius: 15, style: .continuous)
                            .strokeBorder(SilifieldPalette.hairline, lineWidth: 1)
                    }
            }
            Text("最多 16 个字。")
                .font(SilifieldTypography.caption(11))
                .foregroundStyle(SilifieldPalette.inkMuted)
        }
    }

    private var genderSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionLabel(title: "性别", systemImage: "heart.fill")
            HStack(spacing: 10) {
                ForEach(CatGender.allCases, id: \.self) { option in
                    let active = gender == option
                    Button {
                        Haptics.selection()
                        gender = option
                    } label: {
                        HStack(spacing: 6) {
                            Image(systemName: option == .male ? "mars" : "venus")
                                .font(.system(size: 12, weight: .semibold))
                            Text(option.displayName)
                                .font(SilifieldTypography.body(14, weight: .semibold))
                        }
                        .foregroundStyle(active ? Color.white : SilifieldPalette.ink)
                        .frame(maxWidth: .infinity, minHeight: 46)
                        .background {
                            RoundedRectangle(cornerRadius: 14, style: .continuous)
                                .fill(active ? SilifieldPalette.ink : Color.white.opacity(0.52))
                                .overlay {
                                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                                        .strokeBorder(
                                            active ? Color.clear : SilifieldPalette.hairline,
                                            lineWidth: 1
                                        )
                                }
                        }
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(option.displayName)
                    .accessibilityValue(active ? "已选中" : "")
                    .accessibilityIdentifier("catStudio.gender.\(option.rawValue)")
                }
            }
        }
    }

    private var coatSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionLabel(title: "毛色", systemImage: "paintpalette.fill")
            LazyVGrid(
                columns: [
                    GridItem(.flexible(), spacing: 10),
                    GridItem(.flexible(), spacing: 10),
                    GridItem(.flexible(), spacing: 10),
                ],
                spacing: 10
            ) {
                ForEach(CatCoat.allCases, id: \.self) { option in
                    let active = coat == option
                    Button {
                        Haptics.selection()
                        coat = option
                    } label: {
                        VStack(spacing: 5) {
                            CatAvatarTile(coat: option, size: 48)
                            Text(option.displayName)
                                .font(SilifieldTypography.caption(11, weight: .semibold))
                                .foregroundStyle(SilifieldPalette.ink)
                                .lineLimit(1)
                                .minimumScaleFactor(0.75)
                        }
                        .padding(.vertical, 8)
                        .frame(maxWidth: .infinity)
                        .background {
                            RoundedRectangle(cornerRadius: 14, style: .continuous)
                                .fill(active ? option.palette.tile[0] : Color.white.opacity(0.46))
                                .overlay {
                                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                                        .strokeBorder(
                                            active ? SilifieldPalette.ink : SilifieldPalette.hairline,
                                            lineWidth: active ? 1.8 : 1
                                        )
                                }
                        }
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("\(option.displayName)毛色")
                    .accessibilityValue(active ? "已选中" : "")
                    .accessibilityIdentifier("catStudio.coat.\(option.rawValue)")
                }
            }
        }
    }

    private var removeSection: some View {
        Button {
            confirmRemove = true
        } label: {
            Label("移除这只猫", systemImage: "trash")
        }
        .buttonStyle(SecondaryButtonStyle())
        .foregroundStyle(Color(hex: 0xA33A2E))
        .accessibilityIdentifier("catStudio.delete")
    }

    private var missingView: some View {
        InsetCard {
            VStack(alignment: .leading, spacing: 12) {
                Image(systemName: "cat")
                    .font(.system(size: 28, weight: .medium))
                    .foregroundStyle(SilifieldPalette.gold)
                Text("找不到这条猫咪档案")
                    .font(SilifieldTypography.title(18))
                    .foregroundStyle(SilifieldPalette.ink)
                Text("它可能已经被移除了。请回到母舰重新选择。")
                    .font(SilifieldTypography.body(13))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                Button("返回母舰") {
                    app.path = [.mothership]
                }
                .buttonStyle(SecondaryButtonStyle())
            }
        }
    }

    private func loadIfNeeded() {
        guard !loaded else { return }
        loaded = true
        guard let catID, let profile = app.cat(forID: catID) else { return }
        name = profile.name
        gender = profile.gender
        coat = profile.coat
    }

    private func save() {
        guard let normalized = CatProfile.normalizedName(name) else { return }
        if let catID {
            guard app.updateCat(
                id: catID,
                name: normalized,
                gender: gender,
                coat: coat
            ) != nil else {
                return
            }
        } else {
            guard app.addCat(
                name: normalized,
                gender: gender,
                coat: coat
            ) != nil else {
                return
            }
        }
        Haptics.success()
        dismiss()
    }
}
