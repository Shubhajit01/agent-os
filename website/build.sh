#!/bin/sh
# Spike. Bun puts url() files under 128 KB into the CSS as data, so the font and the grain stay
# external and get their hash here. It is done before the build, so that the CSS hash changes too.
set -e
cd "$(dirname "$0")"
rm -rf dist .stage
cp -r public .stage
for file in fonts/mona-sans.woff2 grain.webp; do
  hashed="${file%.*}-$(shasum -a 256 ".stage/$file" | cut -c1-8).${file##*.}"
  mv ".stage/$file" ".stage/$hashed"
  for text in .stage/index.html .stage/styles.css; do
    sed "s|$file|$hashed|g" "$text" >"$text.new"
    mv "$text.new" "$text"
  done
done
bun build .stage/index.html --minify --outdir=dist --external '*.woff2' --external '*.webp'
cp -r .stage/fonts .stage/grain-*.webp .stage/robots.txt .stage/sitemap.xml .stage/preview.png .stage/favicon.ico _headers dist/
rm -rf .stage
