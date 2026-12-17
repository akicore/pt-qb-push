// noinspection ES6PreferShortImport

import { checkSiteMetadataAllow } from "./helper.ts";
import type { ISiteMetadata } from "../types/site.ts";
import type { ISiteMetadataIndexEntry } from "../types/metadataIndex.ts";

export const INDEXED_METADATA_FIELDS = [
  "name",
  "type",
  "schema",
  "isDead",
  "urls",
  "legacyUrls",
  "trackerUrls",
  "aka",
  "tags",
  "version",
  "description",
] as const;

export type TIndexedMetadataField = (typeof INDEXED_METADATA_FIELDS)[number];

export function isIndexedMetadataField(field: PropertyKey): field is TIndexedMetadataField {
  return (INDEXED_METADATA_FIELDS as readonly PropertyKey[]).includes(field);
}

export function pickSiteMetadataIndexEntry(metadata: ISiteMetadata): ISiteMetadataIndexEntry {
  const entry: ISiteMetadataIndexEntry = {
    name: metadata.name,
    type: metadata.type,
    urls: metadata.urls,
  };

  if (metadata.schema) entry.schema = metadata.schema;
  if (metadata.isDead) entry.isDead = true;
  if (metadata.legacyUrls?.length) entry.legacyUrls = metadata.legacyUrls;
  if (metadata.trackerUrls?.length) entry.trackerUrls = metadata.trackerUrls;
  if (metadata.aka?.length) entry.aka = metadata.aka;
  if (metadata.tags?.length) entry.tags = metadata.tags;
  if (metadata.version !== undefined) entry.version = metadata.version;
  if (metadata.description) entry.description = metadata.description;
  if (metadata.userInputSettingMeta && metadata.userInputSettingMeta.length > 0) {
    entry.hasUserInputSettingMeta = true;
    entry.userInputSettingMeta = metadata.userInputSettingMeta.map((m) => ({
      name: m.name,
      label: m.label,
      hint: m.hint,
      required: m.required,
    }));
  }
  if (checkSiteMetadataAllow(metadata, "search")) entry.hasSearch = true;
  if (checkSiteMetadataAllow(metadata, "userInfo")) entry.hasUserInfo = true;
  if (metadata.searchEntry) {
    entry.searchEntries = Object.fromEntries(
      Object.entries(metadata.searchEntry).map(([key, value]) => [
        key,
        {
          name: value?.name ?? key,
          ...(typeof value?.enabled === "boolean" ? { enabled: value.enabled } : {}),
        },
      ]),
    );
  }

  return entry;
}
