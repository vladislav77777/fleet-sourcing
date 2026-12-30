import { readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { transformSync } from "esbuild";
const source = "../apps/storefront/src/app/sourcing/";
for (const file of ["policy.ts", "documents.ts", "desk.ts", "page.tsx"]) {
  const js = transformSync(readFileSync(source + file, "utf8"), {
    loader: "tsx",
    jsx: "automatic",
    target: "es2022",
  });
  writeFileSync("app/" + file.split(".")[0] + ".js", js.code);
}
for (const file of ["catalog.json", "fleet.css"])
  copyFileSync(source + file, "app/" + file);
