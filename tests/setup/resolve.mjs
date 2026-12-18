// Loaded with `node --import` before the tests (package.json "test"). Lets
// the tests import app modules the way the app does:
// - "@/..." resolves to src/... (tsconfig "paths"),
// - extension-less imports between .ts files find the .ts file,
// - "server-only" resolves to its empty server build, as it does in Next's
//   server bundles; the browser build is the one that throws.
// Pure modules only: nothing here stubs Supabase or vendor clients, so a
// test that pulls those in fails loudly instead of reaching a live service.
import { existsSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const SRC = fileURLToPath(new URL("../../src/", import.meta.url));
const EXTENSIONS = [".ts", ".tsx", "/index.ts", "/index.tsx"];

function findSource(path) {
  if (existsSync(path) && statSync(path).isFile()) return path;
  for (const extension of EXTENSIONS) {
    if (existsSync(path + extension)) return path + extension;
  }
  return null;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") {
      return nextResolve(specifier, {
        ...context,
        conditions: [...context.conditions, "react-server"],
      });
    }

    let candidate = null;
    if (specifier.startsWith("@/")) {
      candidate = SRC + specifier.slice(2);
    } else if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      context.parentURL?.startsWith("file:") &&
      /\.tsx?$/.test(context.parentURL)
    ) {
      candidate = fileURLToPath(new URL(specifier, context.parentURL));
    }

    if (candidate) {
      const found = findSource(candidate);
      if (found) {
        return { url: pathToFileURL(found).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});
