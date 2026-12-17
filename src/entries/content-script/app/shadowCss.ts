/**
 * 将 Tailwind CSS v4 编译产物适配到 Chrome Closed Shadow DOM：
 * 1. Chrome 会忽略 Shadow Root 内部的 `@property` 声明，因此提取每个 `@property` 的 `initial-value`
 *    注入到 `@layer properties` 中（低于 `@layer utilities` 优先级），确保阴影/边框/渐变/缩放完全生效；
 * 2. `:root` 替换为 `:host`；
 * 3. 将 `rem` 固定换算为 `px`（1rem = 16px），防止旧版 PT 站设置 `html { font-size: 12px }` 导致浮层变形。
 */
export function normalizeShadowCss(rawCss: string): string {
  const propDeclarations: string[] = [];
  const propertyRuleRegex = /@property\s+(--[\w-]+)\s*\{([^}]*)\}/g;

  for (const match of rawCss.matchAll(propertyRuleRegex)) {
    const propName = match[1];
    const body = match[2];
    const initMatch = body.match(/initial-value\s*:\s*([^;]+)/);
    const initialValue = initMatch ? initMatch[1].trim() : "initial";
    propDeclarations.push(`${propName}:${initialValue};`);
  }

  const transformed = rawCss
    .replaceAll(":root", ":host")
    .replace(/(\d*\.?\d+)rem\b/g, (_, num) => `${Number.parseFloat(num) * 16}px`);

  if (propDeclarations.length === 0) {
    return transformed;
  }

  const fallbackLayer = `@layer properties{*,::before,::after,::backdrop{${propDeclarations.join("")}}}\n`;
  return fallbackLayer + transformed;
}
