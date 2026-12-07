// ESLint for `npm run lint` (and so `npm run check`, the pre-push hook and CI).
// Everything here is Node ESM except the one file that runs in a browser page.
// The client JS that dashboard.js, game.js, numbers.js, admin.js and nav.js
// send to the browser lives inside template strings, so ESLint never sees it.
import js from "@eslint/js";
import globals from "globals";

export default [
  {
    // pixellab/ is the art working folder; assets/ is images and manifest.json.
    ignores: ["node_modules/", ".claude/", "pixellab/", "assets/"],
  },
  js.configs.recommended,
  {
    files: ["**/*.{js,mjs}"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: globals.node,
    },
    rules: {
      // `try { … } catch {}` is this codebase's "best effort, failure is fine"
      // (cleanup, JSON.parse with a fallback already in place).
      "no-empty": ["error", { allowEmptyCatch: true }],
    },
  },
  {
    // The Autoplayer's in-page half: injected into /game as a plain script and
    // wrapped in a function by the launcher, so it returns at top level.
    files: ["scripts/autoplayer/page.js"],
    languageOptions: {
      sourceType: "script",
      parserOptions: { ecmaFeatures: { globalReturn: true } },
      globals: globals.browser,
    },
  },
];
