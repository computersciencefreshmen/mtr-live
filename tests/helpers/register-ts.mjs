import { registerHooks } from "node:module";

const libPrefix = new URL("../../lib/", import.meta.url).href;
const appApiPrefix = new URL("../../app/api/", import.meta.url).href;
let registered = false;

/**
 * Allows Node 24's native TypeScript execution to follow the extensionless
 * relative imports targeting `lib/` used under Next.js bundler resolution.
 */
export function registerLibTsHooks() {
  if (registered) return;
  registered = true;
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (
        (context.parentURL?.startsWith(libPrefix) || context.parentURL?.startsWith(appApiPrefix)) &&
        (specifier.startsWith("./") || specifier.startsWith("../")) &&
        !/\.[a-z]+$/i.test(specifier) &&
        new URL(specifier, context.parentURL).href.startsWith(libPrefix)
      ) {
        return nextResolve(`${specifier}.ts`, context);
      }
      return nextResolve(specifier, context);
    },
  });
}
