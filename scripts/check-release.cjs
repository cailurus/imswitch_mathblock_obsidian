const { execFileSync } = require("node:child_process");
const { readFileSync } = require("node:fs");
const path = require("node:path");

function checkRelease(tag, directory) {
  if (!/^\d+\.\d+\.\d+$/.test(tag) || !directory) {
    throw new Error("Usage: node scripts/check-release.cjs <x.y.z tag> <asset directory>");
  }

  const git = (...args) => execFileSync("git", ["-C", path.join(__dirname, ".."), ...args]);
  const commit = git("rev-parse", "--verify", `refs/tags/${tag}^{commit}`).toString().trim();
  for (const filename of ["manifest.json", "main.js"]) {
    const tagged = git("show", `${commit}:${filename}`);
    const asset = readFileSync(path.join(directory, filename));
    if (!asset.equals(tagged)) throw new Error(`${filename} differs from tag ${tag} (${commit})`);
    if (filename === "manifest.json" && JSON.parse(asset).version !== tag) {
      throw new Error(`manifest.json version must match tag ${tag}`);
    }
    console.log(`${filename} matches tag ${tag} (${commit})`);
  }
}

try {
  checkRelease(process.argv[2], process.argv[3]);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
