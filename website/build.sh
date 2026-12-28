#!/bin/sh
# Spike. Bun puts url() files under 128 KB into the CSS as data, so the font and the grain stay external.
set -e
cd "$(dirname "$0")"
rm -rf dist
bun build ./public/index.html --minify --outdir=dist --external '*.woff2' --external '*.webp'
cp -r public/fonts public/grain.webp public/robots.txt public/sitemap.xml public/preview.png public/favicon.ico _headers dist/
