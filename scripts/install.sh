#!/usr/bin/env bash
# Install node_modules from the lockfile without registering slash commands
# with Discord, for a fresh checkout or worktree, and for CI.
#
#   scripts/install.sh
#
# A plain `npm ci` runs package.json's postinstall, `npm run register`, which
# pushes the slash command list to Discord with whatever credentials .env
# holds (and 401s without them). So this installs with --ignore-scripts, which
# skips every install script, then runs only the ones the app needs:
#   - better-sqlite3's, which fetches (or builds) its native binding: without
#     it the DB can't open;
#   - sharp's, which only checks that its prebuilt @img/sharp-* binary arrived
#     and builds from source if not. @napi-rs/canvas has no install script;
#     its prebuilt binary is an optional dependency, like sharp's.
#   - package.json's prepare, which points git at .githooks/ (the pre-push
#     hook).
# `npm rebuild <names>` runs those packages' scripts and never the root's, so
# register stays out of it. Then it loads all three native modules, so a
# missing binary fails here rather than at the first request.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

npm ci --ignore-scripts
npm rebuild better-sqlite3 sharp
npm run prepare

node --input-type=module -e '
const { default: Database } = await import("better-sqlite3");
new Database(":memory:").prepare("select 1").get();
const { default: sharp } = await import("sharp");
await sharp({ create: { width: 1, height: 1, channels: 3, background: "#000" } }).png().toBuffer();
const { createCanvas } = await import("@napi-rs/canvas");
createCanvas(1, 1).toBuffer("image/png");
console.log("install: better-sqlite3, sharp and @napi-rs/canvas load");
'
