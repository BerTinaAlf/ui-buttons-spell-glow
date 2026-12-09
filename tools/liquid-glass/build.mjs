import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { build } from "esbuild";
import postcss from "postcss";
import selectorParser from "postcss-selector-parser";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const banner = "/*! Liquid Glass UI — MIT, Bilal Abdullah Gürşen. Upstream sources copied verbatim; see scripts/vendor/liquid-glass/UPSTREAM.md. */";

const compiled = await build({
  absWorkingDir: here, entryPoints: ["hotbar.tsx"], outfile: path.join(root, "scripts/vendor/liquid-glass-hotbar.mjs"),
  bundle: true, format: "esm", platform: "browser", target: "es2022", jsx: "automatic", minify: true,
  define: { "process.env.NODE_ENV": '"production"' }, banner: { js: banner }, legalComments: "eof",
  nodePaths: [path.join(here, "node_modules")], metafile: true
});
const packages = new Map();
for (const input of Object.keys(compiled.metafile.inputs)) {
  if (!input.includes("node_modules")) continue;
  let dir = path.dirname(path.resolve(here, input));
  while (dir !== path.dirname(dir)) {
    try {
      const pkg = JSON.parse(await fs.readFile(path.join(dir, "package.json"), "utf8"));
      if (pkg.name) packages.set(`${pkg.name}@${pkg.version}`, dir);
      break;
    } catch { dir = path.dirname(dir); }
  }
}
let notices = `${banner}\n\n${await fs.readFile(path.join(root, "scripts/vendor/liquid-glass/LICENSE"), "utf8")}\n`;
for (const [name, dir] of [...packages].sort()) {
  const license = (await fs.readdir(dir)).find(file => /^licen[cs]e(?:\.txt|\.md)?$/i.test(file));
  if (!license) throw new Error(`Missing bundled dependency license: ${name}`);
  notices += `\n--- ${name} ---\n\n${await fs.readFile(path.join(dir, license), "utf8")}\n`;
  for (const file of (await fs.readdir(dir)).filter(file => /^notice(?:\.txt|\.md)?$/i.test(file))) {
    notices += `\n${await fs.readFile(path.join(dir, file), "utf8")}\n`;
  }
}
await fs.writeFile(path.join(root, "scripts/vendor/LICENSE-liquid-glass-hotbar.txt"), notices);
const cli = path.join(here, "node_modules/@tailwindcss/cli/dist/index.mjs");
const generated = path.join(here, ".tailwind.css");
const result = spawnSync(process.execPath, [cli, "-i", "utilities.css", "-o", generated, "--minify"], { cwd: here, stdio: "inherit" });
if (result.status !== 0) throw new Error("Tailwind build failed.");
const css = postcss.parse(await fs.readFile(generated, "utf8"));
// Utility classes must beat Foundry's hotbar rules, without applying anywhere else.
// The original component source and its injected GLASS_CSS remain unchanged.
css.walkAtRules("layer", rule => {
  if (rule.nodes) rule.replaceWith(...rule.nodes);
  else rule.remove();
});
css.walkRules(rule => {
  if (/keyframes$/.test(rule.parent?.name ?? "")) return;
  rule.selector = selectorParser(selectors => selectors.each(selector => {
    if ([":root", ":host"].includes(selector.toString())) {
      selector.replaceWith(selectorParser().astSync("#hotbar.spell-hotbar-glass").first);
    } else {
      selector.prepend(selectorParser.combinator({ value: " " }));
      selector.prepend(selectorParser.className({ value: "spell-hotbar-glass" }));
      selector.prepend(selectorParser.id({ value: "hotbar" }));
    }
  })).processSync(rule.selector);
});
const layout = await fs.readFile(path.join(here, "hotbar-layout.css"), "utf8");
await fs.writeFile(path.join(root, "styles/liquid-glass-hotbar.css"), `${banner}\n${css.toString()}\n${layout}\n`);
console.log("Built the original Button component and hotbar styles.");
