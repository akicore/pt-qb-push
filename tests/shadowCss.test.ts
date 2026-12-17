import { describe, expect, it } from "vitest";
import { normalizeShadowCss } from "../src/entries/content-script/app/shadowCss.ts";

describe("normalizeShadowCss", () => {
  it("converts @property initial-values into @layer properties fallback, replaces :root, and converts rem to px", () => {
    const raw = [
      `@property --tw-border-style{syntax:"*";inherits:false;initial-value:solid}`,
      `@property --tw-shadow{syntax:"*";inherits:false;initial-value:0 0 #0000}`,
      `@property --tw-blur{syntax:"*";inherits:false}`,
      `:root{--spacing:0.25rem;font-size:1.5rem}`,
    ].join("\n");

    const out = normalizeShadowCss(raw);
    expect(out).toContain("@layer properties{*,::before,::after,::backdrop{--tw-border-style:solid;--tw-shadow:0 0 #0000;--tw-blur:initial;}}");
    expect(out).toContain(":host{--spacing:4px;font-size:24px}");
    expect(out).not.toContain(":root");
    expect(out).not.toContain("rem");
  });
});
