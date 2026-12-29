const SOURCES = /\/(apps\/(desktop|server)|packages\/[^/]+)\/src\/.*\.(tsx?|json)$/;

/** Shows the app's own name in bundled code, as `apps/web/vite/brand.ts` does for the web app. */
export const brandBundle = {
  name: "fihriya-brand",
  transform(code: string, id: string) {
    return SOURCES.test(id.replaceAll("\\", "/")) && /T3\s+Code/.test(code)
      ? { code: code.replaceAll(/T3\s+Code/g, "Fihriya"), map: null }
      : null;
  },
};
