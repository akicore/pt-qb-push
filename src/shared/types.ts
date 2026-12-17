import type { ITorrent } from "@ptd/site/types/torrent";

export interface QBDirectory {
  id: string;
  /** 可选显示别名，例如 "电影-4K" */
  name: string;
  /** 保存目录路径，如 "/downloads/movies"，也支持 "category:movies" */
  path: string;
  /** 自定义 QB 标签（逗号分隔支持多标签，留空则不设置） */
  tag: string;
  /** 可选 QB 分类（留空则不设置） */
  category: string;
}

export interface QBDownloader {
  id: string;
  name: string;
  address: string;
  /** qBittorrent v5.2+ API Key (Authorization: Bearer <token>) */
  token: string;
  /** QB 级默认标签（所有目录默认沿用，若单目录单独填写了 tag 则覆盖此值） */
  defaultTag?: string;
  enabled: boolean;
  /** 通过 Chrome DNR 移除 Origin 头，绕过 QB CSRF 校验 */
  bypassCSRF: boolean;
  /** 添加后自动开始下载（false 则以暂停状态添加） */
  autoStart: boolean;
  directories: QBDirectory[];
  sortIndex: number;
}

export interface SiteOverrideConfig {
  /** 对应站点 userInputSettingMeta 声明的字段键值，如 { token: "..." } / { passkey: "..." } */
  inputSetting: Record<string, string>;
  /** 站点运行时缓存（某些站点用于保存 csrfToken 等） */
  runtimeSettings?: Record<string, any>;
}

export type GenericSiteSchema = "NexusPHP" | "Unit3D" | "Gazelle" | "Luminance";

export interface CustomDomainMapping {
  id: string;
  /** 域名（仅 hostname，如 "pt.example.com"） */
  host: string;
  /** 映射到已有内置站点，或通用 PT 架构模板 */
  targetType: "site" | "schema";
  /** targetType="site" 时为 siteId；targetType="schema" 时为 GenericSiteSchema */
  targetId: string;
  /** 可选备注名称 */
  label?: string;
}

export interface UIPreferences {
  floatingPosition?: { x: number; y: number };
  lastDownloaderId?: string;
  lastDirectoryByDownloader?: Record<string, string>;
  defaultOpenMenu: boolean;
  showContextMenu: boolean;
  enableDragDrop: boolean;
  enableListEnhancement: boolean;
}

export interface ExtensionSettings {
  version: number;
  downloaders: QBDownloader[];
  siteOverrides: Record<string, SiteOverrideConfig>;
  customDomains: CustomDomainMapping[];
  disabledHosts: string[];
  ui: UIPreferences;
}

export const DEFAULT_EXTENSION_SETTINGS: ExtensionSettings = {
  version: 1,
  downloaders: [],
  siteOverrides: {},
  customDomains: [],
  disabledHosts: [],
  ui: {
    defaultOpenMenu: false,
    showContextMenu: true,
    enableDragDrop: true,
    enableListEnhancement: true,
  },
};

export interface MatchedSiteInfo {
  /** 内置站点 id，或通用模板虚拟 id ("generic:NexusPHP") */
  siteId: string;
  /** 如果通过自定义域名绑定到通用模板，给出模板名称 */
  genericSchema?: GenericSiteSchema;
  /** 当前页面匹配到的站点展示名 */
  siteName: string;
  /** 当前匹配页面的 origin（如 https://example.com/），用于镜像域名覆盖 baseURL */
  matchedOrigin: string;
  /** 是否声明了 userInputSettingMeta */
  hasUserInputSettingMeta?: boolean;
}

export interface PushTorrentOptions {
  savePath?: string;
  tag?: string;
  category?: string;
  addAtPaused?: boolean;
  autoTMM?: boolean;
  skipChecking?: boolean;
  sequentialDownload?: boolean;
  firstLastPiecePrio?: boolean;
}

export interface PushTorrentPayload {
  torrent: Partial<ITorrent>;
  downloaderId: string;
  directoryId?: string;
  options?: PushTorrentOptions;
  /** 站点匹配上下文（处理自定义镜像域名或通用模板） */
  siteMatch?: MatchedSiteInfo;
}

export interface PushTorrentResult {
  success: boolean;
  downloaderName?: string;
  message?: string;
  needSiteConfig?: {
    siteId: string;
    siteName: string;
  };
}

export interface TestQBResult {
  success: boolean;
  version?: string;
  webApiVersion?: string;
  message?: string;
}
