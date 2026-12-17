import SwiftUI

private struct ProbeProduct: Identifiable {
    let id: String
    let name: String
    let category: String
    let description: String
    let symbol: String
    let tint: Color
    let background: [Color]
    let model: String
    let colorName: String
}

private let waterStation = ProbeProduct(
    id: "smart-water",
    name: "宠物饮水舱",
    category: "饮水",
    description: "内嵌式饮水盘减少飞溅，全天记录猫咪的饮水状态。",
    symbol: "drop.fill",
    tint: Color(hex: 0x3D7C9A),
    background: [Color(hex: 0xDCEAF1), Color(hex: 0xB8D4E0)],
    model: "标准版",
    colorName: "星海蓝"
)

private let probeProducts: [ProbeProduct] = [
    ProbeProduct(
        id: "smart-feeder",
        name: "宠物投食机",
        category: "喂食",
        description: "按餐设置投喂时间和份量。",
        symbol: "fork.knife",
        tint: Color(hex: 0x9A6A2D),
        background: [Color(hex: 0xF6E9D4), Color(hex: 0xEAD4B1)],
        model: "标准版",
        colorName: "星舰白"
    ),
    ProbeProduct(
        id: "auto-litter",
        name: "自动猫砂盆",
        category: "清洁",
        description: "自动清洁、除臭抑菌。",
        symbol: "sparkles",
        tint: Color(hex: 0x4D6855),
        background: [Color(hex: 0xE3ECDF), Color(hex: 0xC8D9C5)],
        model: "单猫版",
        colorName: "极光青"
    ),
    ProbeProduct(
        id: "pet-camera",
        name: "宠物摄像头",
        category: "看护",
        description: "高清监控与双向语音。",
        symbol: "video.fill",
        tint: Color(hex: 0x46536B),
        background: [Color(hex: 0xDEE4EE), Color(hex: 0xC0CADB)],
        model: "高清版",
        colorName: "星舰白"
    ),
    ProbeProduct(
        id: "pet-tracker",
        name: "宠物定位器",
        category: "安全",
        description: "实时定位，帮助发现走失风险。",
        symbol: "location.fill",
        tint: Color(hex: 0x9B5B3A),
        background: [Color(hex: 0xF2E3D8), Color(hex: 0xE4C9B7)],
        model: "轻量版",
        colorName: "火星橙"
    ),
]

struct ProbeView: View {
    @State private var purchaseProduct: ProbeProduct?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 28) {
                hero
                moreProducts
            }
            .padding(.horizontal, 20)
            .padding(.top, 8)
            .padding(.bottom, 40)
        }
        .background {
            SilifieldBackground()
        }
        .navigationTitle("探针")
        .navigationBarTitleDisplayMode(.large)
        .toolbarBackground(SilifieldPalette.canvas, for: .navigationBar)
        .toolbarBackground(.visible, for: .navigationBar)
        .sheet(item: $purchaseProduct) { product in
            PurchaseSheet(product: product)
        }
    }

    private var hero: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .firstTextBaseline) {
                Text(waterStation.name)
                    .font(SilifieldTypography.display(32))
                    .foregroundStyle(SilifieldPalette.ink)
                Spacer(minLength: 8)
                Text(waterStation.category)
                    .font(SilifieldTypography.caption(11, weight: .semibold))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(
                        Capsule(style: .continuous)
                            .fill(Color.white.opacity(0.50))
                    )
            }

            ZStack {
                RoundedRectangle(cornerRadius: 30, style: .continuous)
                    .fill(
                        LinearGradient(
                            colors: waterStation.background,
                            startPoint: .topLeading,
                            endPoint: .bottomTrailing
                        )
                    )

                Circle()
                    .fill(Color.white.opacity(0.34))
                    .frame(width: 176, height: 176)
                    .blur(radius: 2)
                    .offset(x: 92, y: -72)

                Image(systemName: waterStation.symbol)
                    .font(.system(size: 76, weight: .medium))
                    .foregroundStyle(waterStation.tint)
                    .frame(width: 178, height: 178)
                    .background(
                        Circle()
                            .fill(Color(hex: 0xFFFDF8).opacity(0.66))
                    )
                    .overlay {
                        Circle()
                            .strokeBorder(Color.white.opacity(0.8), lineWidth: 1)
                    }
                    .shadow(color: waterStation.tint.opacity(0.24), radius: 22, x: 0, y: 16)
            }
            .frame(height: 228)
            .overlay(alignment: .bottomLeading) {
                HStack(spacing: 8) {
                    Image(systemName: "sparkle")
                    Text("\(waterStation.model) · \(waterStation.colorName)")
                }
                .font(SilifieldTypography.caption(12, weight: .semibold))
                .foregroundStyle(SilifieldPalette.ink)
                .padding(.horizontal, 13)
                .padding(.vertical, 8)
                .background(
                    Capsule(style: .continuous)
                        .fill(Color.white.opacity(0.70))
                )
                .padding(18)
            }

            InsetCard {
                VStack(spacing: 0) {
                    FeatureRow(systemImage: "drop.fill", title: "内嵌式防飞溅", description: "饮水盘收进舱体，减少饮水时的飞溅。")
                    Divider().overlay(SilifieldPalette.hairline)
                    FeatureRow(systemImage: "video.fill", title: "全天超清监控", description: "记录猫咪的饮水画面与状态。")
                    Divider().overlay(SilifieldPalette.hairline)
                    FeatureRow(systemImage: "sparkles", title: "猫咪数字孪生", description: "采集外观信息，用于构建它的数字孪生体。")
                }
            }

            Button {
                Haptics.selection()
                purchaseProduct = waterStation
            } label: {
                HStack(spacing: 8) {
                    Text("查看购买渠道")
                    Image(systemName: "arrow.up.right")
                        .font(.system(size: 13, weight: .semibold))
                }
            }
            .buttonStyle(PrimaryButtonStyle(verticalPadding: 0))
            .accessibilityIdentifier("probe.buy.water")
        }
    }

    private var moreProducts: some View {
        VStack(alignment: .leading, spacing: 14) {
            SectionLabel(title: "更多产品", systemImage: "square.grid.2x2.fill")

            ForEach(probeProducts) { product in
                ProbeProductCard(product: product) {
                    Haptics.selection()
                    purchaseProduct = product
                }
            }
        }
    }
}

private struct FeatureRow: View {
    let systemImage: String
    let title: String
    let description: String

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: systemImage)
                .font(.system(size: 15, weight: .semibold))
                .foregroundStyle(SilifieldPalette.clay)
                .frame(width: 22)
            VStack(alignment: .leading, spacing: 3) {
                Text(title)
                    .font(SilifieldTypography.body(14, weight: .semibold))
                    .foregroundStyle(SilifieldPalette.ink)
                Text(description)
                    .font(SilifieldTypography.body(13))
                    .foregroundStyle(SilifieldPalette.inkMuted)
                    .lineSpacing(2)
            }
        }
        .padding(.vertical, 12)
    }
}

private struct ProbeProductCard: View {
    let product: ProbeProduct
    let onPurchase: () -> Void

    var body: some View {
        InsetCard {
            HStack(alignment: .top, spacing: 14) {
                ZStack {
                    RoundedRectangle(cornerRadius: 18, style: .continuous)
                        .fill(
                            LinearGradient(
                                colors: product.background,
                                startPoint: .topLeading,
                                endPoint: .bottomTrailing
                            )
                        )
                    Image(systemName: product.symbol)
                        .font(.system(size: 27, weight: .medium))
                        .foregroundStyle(product.tint)
                }
                .frame(width: 76, height: 76)

                VStack(alignment: .leading, spacing: 5) {
                    HStack(spacing: 8) {
                        Text(product.name)
                            .font(SilifieldTypography.title(16))
                            .foregroundStyle(SilifieldPalette.ink)
                        Text(product.category)
                            .font(SilifieldTypography.caption(10, weight: .semibold))
                            .foregroundStyle(SilifieldPalette.inkMuted)
                            .padding(.horizontal, 7)
                            .padding(.vertical, 3)
                            .background(
                                Capsule(style: .continuous)
                                    .fill(Color.white.opacity(0.50))
                            )
                    }

                    Text(product.description)
                        .font(SilifieldTypography.body(13))
                        .foregroundStyle(SilifieldPalette.inkMuted)
                        .lineSpacing(2)

                    Button(action: onPurchase) {
                        HStack(spacing: 4) {
                            Text("查看购买渠道")
                            Image(systemName: "chevron.right")
                                .font(.system(size: 10, weight: .bold))
                        }
                        .font(SilifieldTypography.body(13, weight: .semibold))
                        .foregroundStyle(SilifieldPalette.clay)
                        .padding(.top, 4)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("查看\(product.name)购买渠道")
                }
            }
        }
    }
}

private struct PurchaseSheet: View {
    @Environment(\.dismiss) private var dismiss
    let product: ProbeProduct

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 16) {
                Text(product.description)
                    .font(SilifieldTypography.body(14))
                    .foregroundStyle(SilifieldPalette.inkMuted)

                PurchaseLink(
                    title: "淘宝",
                    systemImage: "bag.fill",
                    url: URL(string: "https://www.taobao.com")!
                )
                PurchaseLink(
                    title: "京东",
                    systemImage: "bag.fill",
                    url: URL(string: "https://www.jd.com")!
                )
                Spacer(minLength: 0)
            }
            .padding(20)
            .background(SilifieldPalette.canvas)
            .navigationTitle(product.name)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("完成") {
                        dismiss()
                    }
                }
            }
        }
        .presentationDetents([.height(300)])
        .presentationDragIndicator(.visible)
    }
}

private struct PurchaseLink: View {
    let title: String
    let systemImage: String
    let url: URL

    var body: some View {
        Link(destination: url) {
            HStack(spacing: 12) {
                Image(systemName: systemImage)
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(SilifieldPalette.clay)
                Text("\(title) 购买")
                    .font(SilifieldTypography.body(15, weight: .semibold))
                    .foregroundStyle(SilifieldPalette.ink)
                Spacer()
                Image(systemName: "arrow.up.right")
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(SilifieldPalette.inkMuted)
            }
            .padding(.horizontal, 16)
            .frame(minHeight: 54)
            .background {
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .fill(Color.white.opacity(0.50))
                    .overlay {
                        RoundedRectangle(cornerRadius: 16, style: .continuous)
                            .strokeBorder(Color.white.opacity(0.63), lineWidth: 1)
                    }
            }
        }
        .buttonStyle(.plain)
    }
}
