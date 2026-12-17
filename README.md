# PT-QB 助手 (`pt-qb-push`)

面向 Chrome 的轻量 PT 推种浏览器扩展（Manifest V3），从 [PT-depiler](https://github.com/pt-plugins/PT-depiler)（MIT License）提炼并重构核心推种能力，剔除搜索、下载历史、媒体中心等冗余模块，专注**多 qBittorrent Token 鉴权管理**与**站内高效推送**。

## 核心特性

1. **多 qBittorrent 管理（纯 Token 授权）**
   - 仅使用 qBittorrent v5.2+ API Key（`Authorization: Bearer <token>`），无需用户名与密码。
   - 内置 Chrome `declarativeNetRequest` 自动绕过 CSRF 校验，支持一键测试连接与读取 QB 已有标签/分类。
   - 每个 QB 支持设置**全局默认标签（`defaultTag`）**，所有目录默认沿用；同时支持**一行一条路径批量导入目录**（可选 `路径 | 别名 | 单独标签 | 分类`），单目录填写标签时自动覆盖全局默认标签，并支持可选分类（Category）。
2. **右键菜单快捷推送**
   - 在 PT 站点右键任意种子下载链接 / 磁力链接 / M-Team 详情链接，直接选择 `QB 下载器 → 目录（附带标签与分类）` 推送。
   - 自动携带浏览器 Cookies 本地拉取 `.torrent` 中转上传至 QB，推送结果通过 Chrome 通知反馈。
3. **PT 站内右侧悬浮菜单（Shadow DOM 样式隔离）**
   - **免配置自动识别 336+ 活跃内置 PT/BT 站点**（普通站直接复用浏览器 Cookies，无需逐一添加站点）。
   - 支持 **推送到 QB**（快捷目录卡片一键推送 + 临时覆写标签/暂停/跳校验）、**高级列表**（表格筛选、选有做种/未做种/仅选 Free、批量推送与批量复制链接）、**复制下载链接**、**拖拽种子链接到悬浮球推送**。
   - 少数 API 站（如 M-Team、Piggo、Rousi Pro）可在配置页「站点补充」按需填入 Token/Passkey；新站或镜像域名可映射至已有站点或通用模板（NexusPHP / Unit3D / Gazelle / Luminance）。
4. **Popup 快捷配置 + 独立完整配置页**
   - 点击浏览器工具栏扩展图标即可弹出完整配置面板，支持右上角一键在独立标签页展开编辑，支持配置 JSON 导入/导出备份。

## 开发与打包

需要 Node.js >= 20：

```bash
# 安装依赖
npm install

# 类型检查
npm run typecheck

# 运行单元测试
npm test

# 构建 Chrome 扩展目录 (dist-chrome/)
npm run build

# 构建并打包为 Chrome 分发压缩包 (release/pt-qb-push-v<version>-chrome.zip)
npm run build:zip

# 从上游 PT-depiler 同步最新站点规则
npm run sync:sites
```

## 在 Chrome 中安装

1. 执行 `npm run build:zip`（或 `npm run build`），得到 `dist-chrome/` 目录及 `release/pt-qb-push-v1.0.0-chrome.zip`。
2. 打开 Chrome 地址栏进入 `chrome://extensions/`，开启右上角 **开发者模式**。
3. 点击 **加载已解压的扩展程序**，选择 `dist-chrome` 目录（或解压 `.zip` 后的目录）。
4. 点击工具栏中的 **PT-QB 助手** 图标即可配置 qBittorrent 地址、API Token、下载目录及自定义标签。

## 致谢与协议

本项目基于 MIT License 开源；`src/packages/site` 中的 PT 站点定义与架构解析规则衍生自 [PT-depiler](https://github.com/pt-plugins/PT-depiler)（MIT License）。
