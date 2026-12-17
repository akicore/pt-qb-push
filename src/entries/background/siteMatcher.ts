import { activeSiteHostMap, siteMetadataIndex } from "virtual:site-metadata-index";
import type { ExtensionSettings, GenericSiteSchema, MatchedSiteInfo } from "~/shared/types.ts";
import { normalizeHost } from "~/shared/storage.ts";

export function matchUrlToSite(url: string, settings: ExtensionSettings): MatchedSiteInfo | null {
  if (!url || !/^https?:\/\//i.test(url)) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  const origin = `${parsed.origin}/`;

  // 1. 黑名单检查
  const disabledSet = new Set((settings.disabledHosts ?? []).map(normalizeHost).filter(Boolean));
  if (disabledSet.has(host)) {
    return null;
  }

  // 2. 用户自定义域名映射优先（支持镜像域/反代域/未收录小站）
  for (const mapping of settings.customDomains ?? []) {
    if (normalizeHost(mapping.host) === host) {
      if (mapping.targetType === "site") {
        const meta = siteMetadataIndex[mapping.targetId];
        if (meta) {
          return {
            siteId: mapping.targetId,
            siteName: mapping.label?.trim() || meta.name,
            matchedOrigin: origin,
            hasUserInputSettingMeta: meta.hasUserInputSettingMeta,
          };
        }
      } else if (mapping.targetType === "schema") {
        return {
          siteId: `generic:${host}`,
          genericSchema: mapping.targetId as GenericSiteSchema,
          siteName: mapping.label?.trim() || host,
          matchedOrigin: origin,
        };
      }
    }
  }

  // 3. 内置 336+ 活跃站点免配置自动识别
  const builtinSiteId = activeSiteHostMap[host];
  if (builtinSiteId) {
    const meta = siteMetadataIndex[builtinSiteId];
    if (meta) {
      return {
        siteId: builtinSiteId,
        siteName: meta.name,
        matchedOrigin: origin,
        hasUserInputSettingMeta: meta.hasUserInputSettingMeta,
      };
    }
  }

  return null;
}

export function matchLinkToSite(
  linkUrl: string,
  pageUrl: string | undefined,
  settings: ExtensionSettings,
): MatchedSiteInfo | null {
  const fromLink = matchUrlToSite(linkUrl, settings);
  if (fromLink) return fromLink;
  if (pageUrl) {
    return matchUrlToSite(pageUrl, settings);
  }
  return null;
}
