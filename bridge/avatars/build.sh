#!/bin/sh
# Rebuilds the bundles: ./build.sh <OpenBot source checkout with its packages installed>
set -e
cd "$(dirname "$0")"
bloub="$1/node_modules/@norbert_bodziony/bloub"
esbuild="$1/node_modules/.bin/esbuild"
export NODE_PATH="$1/node_modules"
"$esbuild" draw.js --bundle --minify --format=iife --conditions=browser \
  --define:import.meta.url=location.href --outfile=draw.bundle.js --log-level=error
"$esbuild" colors.js --bundle --minify --format=esm --platform=node --outfile=colors.bundle.mjs --log-level=error
mkdir -p assets
cp "$bloub"/dist/package/assets/forme-*.webp "$bloub"/dist/package/assets/fred-oeil*.webp "$bloub"/dist/package/assets/boule.webp assets/
