import type { AxiosInstance } from "axios";
import { sendRuntimeMessage } from "@/messages.ts";

export const unsafeHeaders: Record<string, boolean> = {
  "user-agent": true,
  cookie: true,
  "accept-charset": true,
  "accept-encoding": true,
  "access-control-request-headers": true,
  "access-control-request-method": true,
  connection: true,
  "content-length": true,
  date: true,
  dnt: true,
  expect: true,
  "feature-policy": true,
  host: true,
  "keep-alive": true,
  origin: true,
  referer: true,
  te: true,
  trailer: true,
  "transfer-encoding": true,
  upgrade: true,
  via: true,
};

interface AxiosAllowUnsafeHeaderInstance extends AxiosInstance {
  allowUnsafeHeader?: boolean;
}

export function setupReplaceUnsafeHeader(axios: AxiosInstance): AxiosAllowUnsafeHeaderInstance {
  const instance = axios as AxiosAllowUnsafeHeaderInstance;
  if (instance.allowUnsafeHeader) {
    return instance;
  }
  instance.allowUnsafeHeader = true;

  instance.interceptors.request.use(async (config) => {
    if (config.headers) {
      const requestHeaders: chrome.declarativeNetRequest.ModifyHeaderInfo[] = [];

      // AxiosHeaders supports iteration as [key, value] pairs
      const entries: [string, unknown][] =
        typeof (config.headers as any)[Symbol.iterator] === "function"
          ? Array.from(config.headers as any)
          : Object.entries(config.headers);

      for (const [key, value] of entries) {
        const lowerKey = key.toLowerCase();
        if (unsafeHeaders[lowerKey] || lowerKey.startsWith("sec-") || lowerKey.startsWith("proxy-")) {
          requestHeaders.push(
            !value
              ? {
                  header: key,
                  operation: "remove" as chrome.declarativeNetRequest.HeaderOperation,
                }
              : {
                  header: key,
                  operation: "set" as chrome.declarativeNetRequest.HeaderOperation,
                  value: String(value),
                },
          );
          if (typeof (config.headers as any).delete === "function") {
            (config.headers as any).delete(key);
          } else {
            delete (config.headers as any)[key];
          }
        }
      }

      if (requestHeaders.length > 0) {
        const ruleId = Math.floor(Math.random() * 1e7) + 1;
        (config as any).__dnrRuleId = ruleId;

        const requestUrl = instance.getUri({ baseURL: config.baseURL, url: config.url });
        const method = (config.method || "GET").toLowerCase() as chrome.declarativeNetRequest.RequestMethod;

        const rule: chrome.declarativeNetRequest.Rule = {
          id: ruleId,
          priority: 1,
          action: {
            type: "modifyHeaders" as chrome.declarativeNetRequest.RuleActionType,
            requestHeaders,
          },
          condition: {
            urlFilter: requestUrl,
            resourceTypes: [
              "xmlhttprequest" as chrome.declarativeNetRequest.ResourceType,
              "other" as chrome.declarativeNetRequest.ResourceType,
            ],
            requestMethods: [method],
          },
        };

        await sendRuntimeMessage("updateDNRSessionRule", { rule });
      }
    }

    return config;
  });

  function cleanupRule(payload: any) {
    const ruleId = payload?.config?.__dnrRuleId;
    if (typeof ruleId === "number") {
      sendRuntimeMessage("removeDNRSessionRule", { ruleId }).catch(() => {});
    }
  }

  instance.interceptors.response.use(
    (response) => {
      cleanupRule(response);
      return response;
    },
    (error) => {
      cleanupRule(error);
      return Promise.reject(error);
    },
  );

  return instance;
}
