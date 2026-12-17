/// <reference types="vite/client" />

declare const __BROWSER__: "chrome" | "firefox";
declare const __EXT_VERSION__: string;
declare const __BUILD_TAG__: string;
declare const __RESOURCE_SITE_ICONS__: string[];

declare module "virtual:site-metadata-index" {
  import type { TSiteMetadataIndex } from "@ptd/site/types/metadataIndex";

  export interface ISiteHostEntry {
    siteId: string;
    isDead?: true;
  }

  export const siteMetadataIndex: TSiteMetadataIndex;
  /** hostname (lowercase, no port) -> siteId for active sites (urls + legacyUrls) */
  export const activeSiteHostMap: Record<string, string>;
}
