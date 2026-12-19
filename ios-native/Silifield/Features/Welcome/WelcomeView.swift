import SwiftUI

private enum LoginMethod: String, CaseIterable {
    case phone
    case wechat

    var title: String {
        switch self {
        case .phone: "本机手机号"
        case .wechat: "微信账户"
        }
    }

    var fieldLabel: String {
        switch self {
        case .phone: "手机号"
        case .wechat: "微信号"
        }
    }

    var placeholder: String {
        switch self {
        case .phone: "请输入手机号（留空直接体验演示账号）"
        case .wechat: "请输入微信号（留空直接体验演示账号）"
        }
    }

    var icon: String {
        switch self {
        case .phone: "iphone"
        case .wechat: "message"
        }
    }
}

struct WelcomeView: View {
    @EnvironmentObject private var app: AppModel
    @State private var method: LoginMethod = .phone
    @State private var identifier = ""
    @FocusState private var fieldFocused: Bool

    var body: some View {
        ZStack {
            Color(hex: 0xFAF7F0).ignoresSafeArea()

            VStack(spacing: 0) {
                Spacer(minLength: 24)

                VStack(spacing: 32) {
                    VStack(spacing: 14) {
                        BrandMark(tone: .ink, height: 64)

                        VStack(spacing: 4) {
                            Text("硅宠场域")
                                .font(SilifieldTypography.display(26))
                                .tracking(1.5)
                                .foregroundStyle(Color(hex: 0x321F14))

                            Text("SILIFIELD")
                                .font(SilifieldTypography.caption(12))
                                .tracking(3.5)
                                .foregroundStyle(Color(hex: 0x321F14).opacity(0.65))
                        }
                    }

                    VStack(alignment: .leading, spacing: 12) {
                        HStack(spacing: 8) {
                            ForEach(LoginMethod.allCases, id: \.self) { option in
                                let active = method == option
                                Button {
                                    Haptics.selection()
                                    method = option
                                } label: {
                                    HStack(spacing: 6) {
                                        Image(systemName: option.icon)
                                            .font(.system(size: 14, weight: .medium))
                                        Text(option.title)
                                            .font(SilifieldTypography.caption(12))
                                    }
                                    .foregroundStyle(
                                        active
                                            ? Color(hex: 0x171717)
                                            : Color(hex: 0x171717).opacity(0.50)
                                    )
                                    .frame(maxWidth: .infinity, minHeight: 40)
                                    .background {
                                        if active {
                                            RoundedRectangle(cornerRadius: 8, style: .continuous)
                                                .fill(Color.white)
                                                .shadow(color: .black.opacity(0.06), radius: 2, y: 1)
                                        }
                                    }
                                }
                                .buttonStyle(.plain)
                            }
                        }
                        .padding(4)
                        .background(
                            RoundedRectangle(cornerRadius: 10, style: .continuous)
                                .fill(Color(hex: 0xF2F2F3))
                        )

                        HStack(spacing: 6) {
                            Image(systemName: "checkmark.circle")
                                .font(.system(size: 13))
                                .foregroundStyle(Color(hex: 0x047857))
                            Text("个人测试版 · 数据只保存在这台设备")
                                .font(SilifieldTypography.caption(12))
                                .foregroundStyle(Color(hex: 0x171717).opacity(0.55))
                                .accessibilityIdentifier("welcome.localOnly")
                        }

                        VStack(alignment: .leading, spacing: 8) {
                            Text(method.fieldLabel)
                                .font(SilifieldTypography.caption(12))
                                .foregroundStyle(Color(hex: 0x171717).opacity(0.60))

                            TextField(method.placeholder, text: $identifier)
                                .font(SilifieldTypography.body(14))
                                .foregroundStyle(Color(hex: 0x171717))
                                .keyboardType(method == .phone ? .numberPad : .default)
                                .textInputAutocapitalization(.never)
                                .autocorrectionDisabled()
                                .focused($fieldFocused)
                                .padding(.horizontal, 12)
                                .frame(height: 44)
                                .background(
                                    RoundedRectangle(cornerRadius: 8, style: .continuous)
                                        .fill(Color.white)
                                        .overlay {
                                            RoundedRectangle(cornerRadius: 8, style: .continuous)
                                                .strokeBorder(Color(hex: 0x171717).opacity(0.15), lineWidth: 1)
                                        }
                                )
                        }
                    }

                    HStack(spacing: 8) {
                        Button {
                            fieldFocused = false
                            Haptics.lightImpact()
                            app.signInWithDemo()
                        } label: {
                            HStack(spacing: 6) {
                                Image(systemName: "rectangle.portrait.and.arrow.right")
                                    .font(.system(size: 14, weight: .medium))
                                Text("登录")
                                    .font(SilifieldTypography.body(14))
                            }
                            .foregroundStyle(.white)
                            .frame(maxWidth: .infinity, minHeight: 44)
                            .background(
                                RoundedRectangle(cornerRadius: 8, style: .continuous)
                                    .fill(Color(hex: 0x171717))
                            )
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("welcome.enter")

                        Button {
                            fieldFocused = false
                            Haptics.lightImpact()
                            app.signInWithDemo()
                        } label: {
                            HStack(spacing: 6) {
                                Image(systemName: "person.badge.plus")
                                    .font(.system(size: 14, weight: .medium))
                                Text("注册")
                                    .font(SilifieldTypography.body(14))
                            }
                            .foregroundStyle(Color(hex: 0x171717))
                            .frame(maxWidth: .infinity, minHeight: 44)
                            .background(
                                RoundedRectangle(cornerRadius: 8, style: .continuous)
                                    .strokeBorder(Color(hex: 0x171717).opacity(0.20), lineWidth: 1)
                            )
                        }
                        .buttonStyle(.plain)
                    }
                }
                .frame(maxWidth: 360)

                Spacer(minLength: 24)

                Text("上海硅宠场域科技有限公司")
                    .font(SilifieldTypography.caption(12))
                    .foregroundStyle(Color(hex: 0x171717).opacity(0.40))
                    .padding(.bottom, 16)
            }
            .padding(.horizontal, 24)
        }
        .onTapGesture {
            fieldFocused = false
        }
    }
}
