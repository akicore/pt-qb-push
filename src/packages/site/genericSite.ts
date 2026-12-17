import { getSchemaModule, getSite as createBuiltinSite, type TSite } from "./index.ts";
import type { ISiteMetadata, ISiteUserConfig, TSiteUrl } from "./types";
import type { GenericSiteSchema, MatchedSiteInfo, SiteOverrideConfig } from "~/shared/types.ts";

export async function createSiteInstanceForMatch(
  match: MatchedSiteInfo,
  override?: SiteOverrideConfig,
): Promise<TSite> {
  const userConfig: ISiteUserConfig = {
    url: match.matchedOrigin as TSiteUrl,
    inputSetting: { ...(override?.inputSetting ?? {}) },
    runtimeSettings: { ...(override?.runtimeSettings ?? {}) },
    timeout: 30_000,
    allowSearch: true,
    allowQueryUserInfo: false,
  };

  if (match.genericSchema) {
    return await createGenericSchemaSite(
      match.genericSchema,
      match.siteId,
      match.siteName,
      match.matchedOrigin,
      userConfig,
    );
  }

  return await createBuiltinSite(match.siteId, userConfig);
}

async function createGenericSchemaSite(
  schema: GenericSiteSchema,
  siteId: string,
  siteName: string,
  originUrl: string,
  userConfig: ISiteUserConfig,
): Promise<TSite> {
  const schemaModule = await getSchemaModule(schema);
  const SchemaClass = schemaModule.default as unknown as new (
    metadata: ISiteMetadata,
    config: ISiteUserConfig,
  ) => TSite;

  const baseMeta = (schemaModule.SchemaMetadata ?? {}) as Partial<ISiteMetadata>;
  const normalizedUrl = (originUrl.endsWith("/") ? originUrl : `${originUrl}/`) as TSiteUrl;

  const metadata: ISiteMetadata = {
    ...baseMeta,
    version: 1,
    id: siteId,
    name: siteName,
    type: "private",
    schema,
    urls: [normalizedUrl],
    timezoneOffset: schema === "NexusPHP" ? "+0800" : "+0000",
  };

  return new SchemaClass(metadata, userConfig);
}
