import { pick } from "es-toolkit";
import type { AxiosError, AxiosInstance, AxiosRequestConfig, AxiosResponse, AxiosStatic } from "axios";
import { sendRuntimeMessage } from "@/messages.ts";

const cloudflareBlocked5xxCodes = [521, 522, 523];

export function isCloudflareBlocked(response: AxiosResponse | undefined): boolean {
  if (!response) return false;
  try {
    if (response.headers?.["cf-mitigated"] === "challenge") {
      return true;
    }
    if (cloudflareBlocked5xxCodes.includes(response.status)) {
      return true;
    }
    if (response.status === 403) {
      const request = response.request as XMLHttpRequest | undefined;
      const responseText =
        request?.responseType === "document" ? request?.responseXML?.documentElement?.outerHTML : request?.responseText;
      if (typeof responseText === "string" && /Enable JavaScript and cookies to continue/.test(responseText)) {
        return true;
      }
    }
  } catch (e) {
    console.error("[PT-QB] CFBlockCheck error:", e);
  }
  return false;
}

interface AxiosRetryCFInstance extends AxiosInstance {
  __retryCF?: boolean;
}

function fixConfig(axiosInstance: AxiosInstance | AxiosStatic, config: AxiosRequestConfig) {
  if ((axiosInstance.defaults as any).agent === (config as any).agent) delete (config as any).agent;
  if (axiosInstance.defaults.httpAgent === config.httpAgent) delete config.httpAgent;
  if (axiosInstance.defaults.httpsAgent === config.httpsAgent) delete config.httpsAgent;
}

function removeCustomCFCookie(response: AxiosResponse | undefined) {
  const cfCookie = (response?.config as any)?.cfCookie as chrome.cookies.SetDetails | undefined;
  if (cfCookie && cfCookie.url && cfCookie.name) {
    sendRuntimeMessage("removeCookie", { url: cfCookie.url, name: cfCookie.name }).catch(() => {});
  }
}

export function setupRetryWhenCloudflareBlock(axios: AxiosInstance): AxiosRetryCFInstance {
  const instance = axios as AxiosRetryCFInstance;
  if (instance.__retryCF) {
    return instance;
  }
  instance.__retryCF = true;

  instance.interceptors.response.use(
    (response) => {
      removeCustomCFCookie(response);
      return response;
    },
    async (error: AxiosError) => {
      const isCF = isCloudflareBlocked(error.response);
      removeCustomCFCookie(error.response);

      const { config } = error;
      if (!config) return Promise.reject(error);

      if (isCF && (config as any).isCfBlockedRetry !== true) {
        try {
          const fullRequestUrl = instance.getUri(config);
          const parsedUrl = new URL(fullRequestUrl);
          const partitionSiteKey = `${parsedUrl.protocol}//${parsedUrl.hostname}`;

          const cfCookies = await sendRuntimeMessage("getAllCookies", {
            url: fullRequestUrl,
            name: "cf_clearance",
            partitionKey: { topLevelSite: partitionSiteKey },
          });

          if (cfCookies && cfCookies.length > 0) {
            const picked = pick(cfCookies[0], [
              "domain",
              "expirationDate",
              "name",
              "path",
              "sameSite",
              "secure",
              "storeId",
              "value",
            ]);
            const newCfCookie: chrome.cookies.SetDetails = {
              ...picked,
              url: fullRequestUrl,
            };
            await sendRuntimeMessage("setCookie", newCfCookie);

            (config as any).isCfBlockedRetry = true;
            (config as any).cfCookie = newCfCookie;
            fixConfig(instance, config);
            return await instance(config);
          }
        } catch {
          // Fall through to reject original error
        }
      }

      return Promise.reject(error);
    },
  );

  return instance;
}
