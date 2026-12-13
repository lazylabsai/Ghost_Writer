const fs = require("fs");
const path = require("path");
const assert = require("assert");

const intelligenceManagerPath = path.join(
  __dirname,
  "..",
  "electron",
  "IntelligenceManager.ts"
);
const pdfGeneratorPath = path.join(
  __dirname,
  "..",
  "src",
  "utils",
  "pdfGenerator.ts"
);
const appPath = path.join(__dirname, "..", "src", "App.tsx");
const cssPath = path.join(__dirname, "..", "src", "index.css");

const source = fs.readFileSync(intelligenceManagerPath, "utf8");
const pdfSource = fs.readFileSync(pdfGeneratorPath, "utf8");
const appSource = fs.readFileSync(appPath, "utf8");
const cssSource = fs.readFileSync(cssPath, "utf8");

assert(
  !source.includes("this.currentScreenshots.pop()"),
  "Meeting screenshots should not be destructively popped during answer generation."
);

assert(
  source.includes("screenshots: [...this.currentScreenshots]"),
  "Meeting stop snapshot should capture screenshots before state reset."
);

assert(
  source.includes("screenshots: snapshot.screenshots"),
  "Placeholder meetings should persist screenshots immediately."
);

assert(
  source.includes("screenshots: [...data.screenshots]"),
  "Final processed meetings should persist the snapshot screenshot set."
);

assert(
  pdfSource.includes("meeting.screenshots") && pdfSource.includes("doc.addImage"),
  "Meeting PDF exports should include persisted screenshots."
);

assert(
  appSource.includes("ghost-overlay-window stable-cursor") &&
    cssSource.includes(".ghost-overlay-window.stable-cursor *") &&
    cssSource.includes("cursor: default !important"),
  "Meeting overlay should force a stable cursor over all controls."
);

console.log("meeting screenshot persistence regression checks passed");
