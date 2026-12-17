// noinspection ES6PreferShortImport

import type { TSiteID, TSiteUrl } from "./base";
import type { ISiteUserInputMeta, SiteSchema } from "./site";

export interface ISiteMetadataIndexEntry {
  name: string;
  type: "private" | "public";
  schema?: SiteSchema;
  isDead?: true;
  urls: TSiteUrl[];
  legacyUrls?: TSiteUrl[];
  trackerUrls?: TSiteUrl[];
  aka?: string[];
  tags?: string[];
  version?: number;
  description?: string | string[];
  hasUserInputSettingMeta?: true;
  userInputSettingMeta?: ISiteUserInputMeta[];
  hasSearch?: true;
  hasUserInfo?: true;
  searchEntries?: Record<string, { name: string; enabled?: boolean }>;
}

export type TSiteMetadataIndex = Record<TSiteID, ISiteMetadataIndexEntry>;
export type TSiteMetadataIndexEntryWithId = ISiteMetadataIndexEntry & { id: TSiteID };
