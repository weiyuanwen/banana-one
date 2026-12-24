import { createRequire } from "node:module";
import { createCipheriv, randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { execFileSync } from "node:child_process";

const require = createRequire(import.meta.url);
const { minify } = require(process.env.BANANA_TERSER_PATH || "terser");
const root = resolve(".");
const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
const output = join(root, "dist", `banana-one-${manifest.version}-encode`);
const stage = mkdtempSync(join(tmpdir(), "banana-encode-"));
const payload = join(stage, "extension");
const backup = join(stage, "backup");
const entries = ["manifest.json", "popup", "storage", "content", "background", "icons"];

async function minifyScripts(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) await minifyScripts(path);
    else if (entry.name.endsWith(".js")) {
      const result = await minify(readFileSync(path, "utf8"), { compress: true, mangle: true });
      if (!result.code) throw new Error(`Empty minified script: ${path}`);
      writeFileSync(path, result.code);
    }
  }
}

try {
  mkdirSync(payload);
  mkdirSync(backup);
  for (const entry of entries) {
    cpSync(join(root, entry), join(payload, entry), {
      recursive: true,
      filter: (source) => !basename(source).startsWith(".")
    });
  }
  const sourceZip = join(stage, "source.zip");
  execFileSync("zip", ["-q", "-r", sourceZip, ...entries], { cwd: payload });

  for (const entry of ["popup", "storage", "content", "background"]) {
    await minifyScripts(join(payload, entry));
  }
  mkdirSync(join(root, "dist"), { recursive: true });
  execFileSync("zip", ["-q", "-r", join(stage, "extension.zip"), ...entries], { cwd: payload });
  const { copyFileSync } = await import("node:fs");
  copyFileSync(join(stage, "extension.zip"), output + ".zip");

  const keyPath = output + ".key";
  const key = existsSync(keyPath) ? readFileSync(keyPath) : randomBytes(32);
  if (key.length !== 32) throw new Error("Invalid backup key length");
  if (!existsSync(keyPath)) writeFileSync(keyPath, key, { mode: 0o600, flag: "wx" });
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(readFileSync(sourceZip)), cipher.final()]);
  writeFileSync(join(backup, "source.zip.enc"), Buffer.concat([iv, cipher.getAuthTag(), encrypted]));
  writeFileSync(join(backup, "decrypt.mjs"), `import { createDecipheriv } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
const [keyPath, input = "source.zip.enc", output = "source.zip"] = process.argv.slice(2);
if (!keyPath) throw new Error("Usage: node decrypt.mjs KEY_FILE [INPUT] [OUTPUT]");
const data = readFileSync(input);
const decipher = createDecipheriv("aes-256-gcm", readFileSync(keyPath), data.subarray(0, 12));
decipher.setAuthTag(data.subarray(12, 28));
writeFileSync(output, Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]));
`);
  execFileSync("zip", ["-q", "-r", join(stage, "backup.zip"), "source.zip.enc", "decrypt.mjs"], { cwd: backup });
  copyFileSync(join(stage, "backup.zip"), output + "-source.zip");
  console.log(output + ".zip");
  console.log(output + "-source.zip");
  console.log(keyPath);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
