import { registerHooks } from "node:module";

const libPrefix = new URL("../../lib/", import.meta.url).href;
let registered = false;

/**
 * Allows Node 24's native TypeScript execution to follow the extensionless
 * relative imports used inside `lib/` under Next.js bundler resolution.
 */
export function registerLibTsHooks() {
  if (registered) return;
  registered = true;
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (
        context.parentURL?.startsWith(libPrefix) &&
        specifier.startsWith("./") &&
        !/\.[a-z]+$/i.test(specifier)
      ) {
        return nextResolve(`${specifier}.ts`, context);
      }
      return nextResolve(specifier, context);
    },
  });
}
