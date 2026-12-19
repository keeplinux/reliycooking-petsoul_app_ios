import SwiftUI

private struct ProbeVariant: Identifiable, Hashable {
    var id: String { "\(model)·\(color)" }
    let model: String
    let color: String
    let bgHex: UInt32
}

private struct ProbeProduct: Identifiable {
    let id: String
    let name: String
    let category: String
    let description: String
    let imageName: String
    let variants: [ProbeVariant]
}

private let waterStation = ProbeProduct(
    id: "smart-water",
    name: "宠物饮水舱",
    category: "饮水",
    description: "内嵌式饮水盘防飞溅，全天超清监控记录猫咪饮水状态，采集猫咪外观信息以构建数字孪生体。",
    imageName: "ProductWaterStation",
    variants: [
        ProbeVariant(model: "标准版", color: "星海蓝", bgHex: 0xE4EAF2),
        ProbeVariant(model: "标准版", color: "星舰白", bgHex: 0xEEF0F2),
        ProbeVariant(model: "无线版", color: "极光青", bgHex: 0xE0F0ED),
        ProbeVariant(model: "无线版", color: "月尘米", bgHex: 0xF0EAE0),
    ]
)

private let probeProducts: [ProbeProduct] = [
    ProbeProduct(
        id: "smart-feeder",
        name: "宠物投食机",
        category: "喂食",
        description: "按餐设置投喂时间和份量，外出时可远程加餐。",
        imageName: "ProductSmartFeeder",
        variants: [
            ProbeVariant(model: "标准版", color: "星舰白", bgHex: 0xEEF0F2),
            ProbeVariant(model: "标准版", color: "月岩灰", bgHex: 0xE3E4E8),
            ProbeVariant(model: "大容量版", color: "星云紫", bgHex: 0xECE6F4),
            ProbeVariant(model: "大容量版", color: "火星橙", bgHex: 0xF6E7DB),
        ]
    ),
    ProbeProduct(
        id: "auto-litter",
        name: "自动猫砂盆",
        category: "清洁",
        description: "自动清洁、除臭抑菌",
        imageName: "ProductAutoLitter",
        variants: [
            ProbeVariant(model: "单猫版", color: "星舰白", bgHex: 0xEEF0F2),
            ProbeVariant(model: "单猫版", color: "极光青", bgHex: 0xE0F0ED),
            ProbeVariant(model: "双猫版", color: "月岩灰", bgHex: 0xE3E4E8),
            ProbeVariant(model: "双猫版", color: "星云紫", bgHex: 0xECE6F4),
        ]
    ),
    ProbeProduct(
        id: "pet-camera",
        name: "宠物摄像头",
        category: "看护",
        description: "高清监控、双向语音",
        imageName: "ProductPetCamera",
        variants: [
            ProbeVariant(model: "高清版", color: "星舰白", bgHex: 0xEEF0F2),
            ProbeVariant(model: "高清版", color: "深空灰", bgHex: 0xDEE0E4),
            ProbeVariant(model: "云台版", color: "星云紫", bgHex: 0xECE6F4),
            ProbeVariant(model: "云台版", color: "火星橙", bgHex: 0xF6E7DB),
        ]
    ),
    ProbeProduct(
        id: "pet-tracker",
        name: "宠物定位器",
        category: "安全",
        description: "实时定位、防走失",
        imageName: "ProductPetTracker",
        variants: [
            ProbeVariant(model: "轻量版", color: "火星橙", bgHex: 0xF6E7DB),
            ProbeVariant(model: "轻量版", color: "极光青", bgHex: 0xE0F0ED),
            ProbeVariant(model: "长续航版", color: "星舰白", bgHex: 0xEEF0F2),
            ProbeVariant(model: "长续航版", color: "月岩灰", bgHex: 0xE3E4E8),
        ]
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
            .padding(.horizontal, 16)
            .padding(.top, 16)
            .padding(.bottom, 32)
        }
        .background(Color(hex: 0xF7F4ED).ignoresSafeArea())
        .navigationTitle("探针")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .principal) {
                Text("探针")
                    .font(SilifieldTypography.title(17))
                    .foregroundStyle(Color(hex: 0x2D251E))
            }
        }
        .toolbarBackground(Color(hex: 0xF7F4ED), for: .navigationBar)
        .toolbarBackground(.visible, for: .navigationBar)
        .sheet(item: $purchaseProduct) { product in
            PurchaseSheet(product: product)
        }
    }

    private var hero: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(waterStation.name)
                .font(SilifieldTypography.display(28))
                .foregroundStyle(Color(hex: 0x2D251E))

            ZStack {
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .fill(
                        RadialGradient(
                            colors: [
                                Color(hex: 0xF7F4ED),
                                Color(hex: 0xECE8DE),
                                Color(hex: 0xDED9CB),
                            ],
                            center: UnitPoint(x: 0.5, y: 0.35),
                            startRadius: 10,
                            endRadius: 240
                        )
                    )

                Image(waterStation.imageName)
                    .resizable()
                    .interpolation(.high)
                    .scaledToFit()
                    .padding(.vertical, 20)
                    .padding(.horizontal, 28)
                    .blendMode(.multiply)

                NativeWaterStationPreview()
            }
            .aspectRatio(4.0 / 3.0, contentMode: .fit)
            .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))

            VStack(spacing: 0) {
                FeatureRow(
                    systemImage: "drop",
                    title: "内嵌式防飞溅",
                    description: "饮水盘收进舱体，减少猫咪饮水时的飞溅。"
                )
                Divider().overlay(Color(hex: 0x4C3829).opacity(0.10))
                FeatureRow(
                    systemImage: "camera",
                    title: "全天超清监控",
                    description: "全天捕捉猫咪饮水画面，记录饮水状态。"
                )
                Divider().overlay(Color(hex: 0x4C3829).opacity(0.10))
                FeatureRow(
                    systemImage: "faceid",
                    title: "猫咪数字孪生",
                    description: "采集猫咪外观信息，用于构建它的数字孪生体。"
                )
            }
            .padding(.horizontal, 16)
            .background {
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .fill(Color(hex: 0xFFFCF6))
                    .overlay {
                        RoundedRectangle(cornerRadius: 16, style: .continuous)
                            .strokeBorder(Color(hex: 0x4C3829).opacity(0.10), lineWidth: 1)
                    }
            }

            Button {
                Haptics.selection()
                purchaseProduct = waterStation
            } label: {
                HStack(spacing: 6) {
                    Text("查看购买渠道")
                        .font(SilifieldTypography.body(14))
                    Image(systemName: "chevron.right")
                        .font(.system(size: 13, weight: .semibold))
                }
                .foregroundStyle(Color(hex: 0xFFFAF1))
                .frame(maxWidth: .infinity, minHeight: 44)
                .background(
                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                        .fill(Color(hex: 0x493526))
                )
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("probe.buy.water")
        }
    }

    private var moreProducts: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("更多产品")
                .font(SilifieldTypography.title(20))
                .foregroundStyle(Color(hex: 0x2D251E))

            VStack(spacing: 12) {
                ForEach(probeProducts) { product in
                    ProbeProductCard(product: product) {
                        Haptics.selection()
                        purchaseProduct = product
                    }
                    if product.id == "smart-feeder" {
                        CatHouseCard()
                    }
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
                .font(.system(size: 17, weight: .regular))
                .foregroundStyle(Color(hex: 0x825734))
                .frame(width: 22)
                .padding(.top, 2)
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                    .font(SilifieldTypography.body(14))
                    .foregroundStyle(Color(hex: 0x2D251E))
                Text(description)
                    .font(SilifieldTypography.caption(13))
                    .foregroundStyle(Color(hex: 0x625348))
                    .lineSpacing(2)
            }
            Spacer(minLength: 0)
        }
        .padding(.vertical, 10)
    }
}

private struct ProbeProductCard: View {
    let product: ProbeProduct
    let onPurchase: () -> Void
    @State private var selectedIndex = 0

    private var currentVariant: ProbeVariant {
        product.variants[min(selectedIndex, product.variants.count - 1)]
    }

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            ZStack {
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .fill(Color(hex: currentVariant.bgHex))
                Image(product.imageName)
                    .resizable()
                    .scaledToFit()
                    .frame(width: 56, height: 56)
            }
            .frame(width: 76, height: 76)

            VStack(alignment: .leading, spacing: 4) {
                Text(product.name)
                    .font(SilifieldTypography.title(16))
                    .foregroundStyle(Color(hex: 0x2D251E))

                Text(product.description)
                    .font(SilifieldTypography.caption(13))
                    .foregroundStyle(Color(hex: 0x625348))
                    .lineSpacing(2)

                Menu {
                    ForEach(Array(product.variants.enumerated()), id: \.offset) { index, variant in
                        Button {
                            selectedIndex = index
                        } label: {
                            HStack {
                                Text("\(variant.model) · \(variant.color)")
                                if index == selectedIndex {
                                    Image(systemName: "checkmark")
                                }
                            }
                        }
                    }
                } label: {
                    HStack {
                        Text("\(currentVariant.model) · \(currentVariant.color)")
                            .font(SilifieldTypography.caption(13))
                            .foregroundStyle(Color(hex: 0x493526))
                        Spacer()
                        Image(systemName: "chevron.up.chevron.down")
                            .font(.system(size: 11))
                            .foregroundStyle(Color(hex: 0x493526).opacity(0.6))
                    }
                    .padding(.horizontal, 10)
                    .frame(minHeight: 36)
                    .background(
                        RoundedRectangle(cornerRadius: 8, style: .continuous)
                            .fill(Color.white)
                            .overlay {
                                RoundedRectangle(cornerRadius: 8, style: .continuous)
                                    .strokeBorder(Color(hex: 0x4C3829).opacity(0.15), lineWidth: 1)
                            }
                    )
                }
                .padding(.top, 4)
                .accessibilityLabel("\(product.name)型号与配色")

                Button(action: onPurchase) {
                    HStack(spacing: 3) {
                        Text("查看购买渠道")
                        Image(systemName: "chevron.right")
                            .font(.system(size: 11, weight: .semibold))
                    }
                    .font(SilifieldTypography.body(14))
                    .foregroundStyle(Color(hex: 0x755038))
                    .frame(minHeight: 36)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("查看\(product.name)购买渠道")
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(12)
        .background {
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .fill(Color(hex: 0xFFFCF6))
                .overlay {
                    RoundedRectangle(cornerRadius: 16, style: .continuous)
                        .strokeBorder(Color(hex: 0x4C3829).opacity(0.10), lineWidth: 1)
                }
        }
    }
}

private struct CatHouseCard: View {
    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            ZStack {
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .fill(Color(hex: 0xEEE5D6))
                Image(systemName: "house")
                    .font(.system(size: 28, weight: .light))
                    .foregroundStyle(Color(hex: 0x825734))
            }
            .frame(width: 76, height: 76)

            VStack(alignment: .leading, spacing: 4) {
                Text("智能猫窝")
                    .font(SilifieldTypography.title(16))
                    .foregroundStyle(Color(hex: 0x2D251E))
                Text("半封闭休息空间，规划感知窝内温湿度和猫咪进出，方便查看日常休息情况。")
                    .font(SilifieldTypography.caption(13))
                    .foregroundStyle(Color(hex: 0x625348))
                    .lineSpacing(2)
                Text("产品规划中")
                    .font(SilifieldTypography.caption(12))
                    .foregroundStyle(Color(hex: 0x755038))
                    .padding(.top, 2)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(12)
        .background {
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .fill(Color(hex: 0xFFFCF6))
                .overlay {
                    RoundedRectangle(cornerRadius: 16, style: .continuous)
                        .strokeBorder(Color(hex: 0x4C3829).opacity(0.10), lineWidth: 1)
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
                    .foregroundStyle(Color(hex: 0x625348))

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
            .background(Color(hex: 0xF7F4ED))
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
                    .foregroundStyle(Color(hex: 0x825734))
                Text("\(title) 购买")
                    .font(SilifieldTypography.body(15))
                    .foregroundStyle(Color(hex: 0x2D251E))
                Spacer()
                Image(systemName: "arrow.up.right")
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(Color(hex: 0x625348))
            }
            .padding(.horizontal, 16)
            .frame(minHeight: 54)
            .background {
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .fill(Color(hex: 0xFFFCF6))
                    .overlay {
                        RoundedRectangle(cornerRadius: 14, style: .continuous)
                            .strokeBorder(Color(hex: 0x4C3829).opacity(0.12), lineWidth: 1)
                    }
            }
        }
        .buttonStyle(.plain)
    }
}
