import { cpSync, copyFileSync, readdirSync } from "node:fs";
for (const name of readdirSync("out")) {
  if (name === "_next")
    cpSync("out/_next", "../docs/_next", { recursive: true });
  if (name === "index.html" || name.endsWith(".txt"))
    copyFileSync("out/" + name, "../docs/" + name);
}
