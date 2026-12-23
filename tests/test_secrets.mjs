import fs from "fs";
import path from "path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const SKIP = new Set([".git", "node_modules"]);
const TEXT = /\.(js|mjs|html|py|md|css|txt|example|json)$/i;
const hits = [];

function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const fp = path.join(dir, name);
    const st = fs.statSync(fp);
    if (st.isDirectory()) walk(fp);
    else if (TEXT.test(name) || name === ".env.example" || name === ".gitignore") {
      const text = fs.readFileSync(fp, "utf8");
      if (/securityJsCode:\s*["'][0-9a-f]{16,}["']/i.test(text)) hits.push(fp + " securityJsCode");
      if (/const KEY = ["'][0-9a-f]{16,}["']/i.test(text)) hits.push(fp + " KEY");
      if (/AMAP_KEY\s*=\s*[0-9a-f]{16,}/i.test(text)) hits.push(fp + " AMAP_KEY");
      if (/AMAP_SECURITY_CODE\s*=\s*[0-9a-f]{16,}/i.test(text)) hits.push(fp + " AMAP_SECURITY_CODE");
    }
  }
}

walk(ROOT);
if (hits.length) {
  console.error("hardcoded map secrets remain:\n" + hits.join("\n"));
  process.exit(1);
}
console.log("secrets ok");
