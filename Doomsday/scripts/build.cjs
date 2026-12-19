const { cp, mkdir } = require("node:fs/promises");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const output = path.join(root, "dist");
const pages = [
  "checklist.html",
  "dashboard.html",
  "index.html",
  "intro.html",
  "levels.html",
  "map.html",
  "tasks.html"
];

async function build() {
  await mkdir(output, { recursive: true });
  for (const page of pages) {
    await cp(path.join(root, page), path.join(output, page));
  }
  for (const directory of ["css", "js"]) {
    await cp(path.join(root, directory), path.join(output, directory), { recursive: true });
  }
  await cp(path.join(root, "Intro.mp4"), path.join(output, "Intro.mp4"));
  await cp(path.join(root, "back.mp3"), path.join(output, "back.mp3"));
  console.log("Static site copied to dist.");
}

build().catch((error) => {
  console.error("Could not build the static site:", error.message);
  process.exitCode = 1;
});
