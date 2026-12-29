import type { Plugin } from "vite-plus";

const NAME = "Fihriya";
const SOURCES =
  /\/(apps\/web\/src|packages\/(client-runtime|shared|contracts)\/src)\/.*\.(tsx?|json)$/;

/**
 * Shows the app's own name where the copy says the upstream one. Done as the files load, and not in
 * them, so taking in upstream changes never conflicts over a name. Text that must name the upstream
 * project, such as its attribution, writes the two words apart.
 */
export const brandPlugin = (): Plugin => ({
  name: "fihriya-brand",
  enforce: "pre",
  transform: {
    filter: { id: SOURCES, code: /T3\s+Code/ },
    handler(code) {
      return { code: code.replaceAll(/T3\s+Code/g, NAME), map: null };
    },
  },
});
