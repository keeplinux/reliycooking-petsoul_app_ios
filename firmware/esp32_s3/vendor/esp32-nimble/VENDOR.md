# esp32-nimble 0.11.1（本地适配副本）

上游 0.11.1 面向 IDF 5.2 及更早版本，`NimbleProperties` 为 u16；本工程使用 ESP-IDF 5.3，
其 NimBLE 将 `ble_gatt_chr_flags` 定义为 `uint32_t`，直接依赖会在 `ble_service.rs` 编译失败。

此处仅做一处适配：`flags: chr.properties.bits() as _`。其余源码与上游一致，许可证见同目录 LICENSE。
上游发布兼容版本后可改回 `esp32-nimble = "0.11"` 并删除本目录。

第二处适配：`src/lib.rs` 顶部放行 `dangerous_implicit_autorefs`（上游 0.11.1 的裸指针自动取引用在当前工具链上默认报错）。
