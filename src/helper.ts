export const isProd = import.meta.env.PROD;
export const isDebug = !isProd;

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
