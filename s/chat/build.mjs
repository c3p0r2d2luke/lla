import { cp, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import JavaScriptObfuscator from "javascript-obfuscator";

const chatDirectory = dirname(fileURLToPath(import.meta.url));
const projectDirectory = resolve(chatDirectory, "..");
const sourcePublicDirectory = resolve(chatDirectory, "public");
const buildPublicDirectory = resolve(chatDirectory, "dist/public");
const typeScriptCompiler = resolve(projectDirectory, "node_modules/typescript/bin/tsc");

await rm(buildPublicDirectory, { recursive: true, force: true });
await mkdir(buildPublicDirectory, { recursive: true });
await cp(sourcePublicDirectory, buildPublicDirectory, { recursive: true });

execFileSync(
  process.execPath,
  [typeScriptCompiler, "-p", resolve(chatDirectory, "tsconfig.json")],
  { cwd: projectDirectory, stdio: "inherit" },
);

async function obfuscateJavaScript(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const filePath = resolve(directory, entry.name);
    if (entry.isDirectory()) {
      await obfuscateJavaScript(filePath);
    } else if (entry.isFile() && entry.name.endsWith(".js")) {
      const source = await readFile(filePath, "utf8");
      const result = JavaScriptObfuscator.obfuscate(source, {
        compact: true,
        controlFlowFlattening: false,
        identifierNamesGenerator: "hexadecimal",
        renameGlobals: false,
        renameProperties: false,
        selfDefending: false,
        sourceMap: false,
        stringArray: true,
        stringArrayEncoding: [],
        stringArrayThreshold: 0.5,
      });
      await writeFile(filePath, result.getObfuscatedCode());
    }
  }
}

async function getFiles(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const filePath = resolve(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...await getFiles(filePath));
    } else if (entry.isFile()) {
      files.push(filePath);
    }
  }
  return files;
}

function shortName(index) {
  let name = "";
  do {
    name = String.fromCharCode(97 + (index % 26)) + name;
    index = Math.floor(index / 26) - 1;
  } while (index >= 0);
  return `${name}.js`;
}

async function renameJavaScriptAssets(directory) {
  const files = (await getFiles(directory))
    .filter((filePath) => filePath.endsWith(".js"))
    .sort();
  const renames = files.map((filePath, index) => ({
    filePath,
    temporaryPath: `${filePath}.build-tmp`,
    newPath: resolve(dirname(filePath), shortName(index)),
  }));
  const fileNames = new Map(
    renames.map(({ filePath, newPath }) => [
      filePath.slice(directory.length + 1).split(/[\\/]/).pop(),
      newPath.split(/[\\/]/).pop(),
    ]),
  );

  for (const { filePath, temporaryPath } of renames) {
    await rename(filePath, temporaryPath);
  }
  for (const { temporaryPath, newPath } of renames) {
    await rename(temporaryPath, newPath);
  }

  for (const filePath of await getFiles(directory)) {
    if (!/\.(?:css|html|js|json|webmanifest)$/i.test(filePath)) continue;
    let contents = await readFile(filePath, "utf8");
    for (const [oldName, newName] of fileNames) {
      const escapedName = oldName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      contents = contents.replace(
        new RegExp(`(?<![\\w.-])${escapedName}(?![\\w.-])`, "g"),
        newName,
      );
    }
    await writeFile(filePath, contents);
  }
}

execFileSync(
  process.execPath,
  [typeScriptCompiler, "-p", resolve(chatDirectory, "tsconfig.server.json")],
  { cwd: projectDirectory, stdio: "inherit" },
);

const buildDirectory = resolve(chatDirectory, "dist");
await obfuscateJavaScript(buildDirectory);
await renameJavaScriptAssets(buildPublicDirectory);
