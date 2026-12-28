#!/bin/sh
# Bun puts url() files under 128 KB into the CSS as data, so the font and the grain stay external.
# The grain gets its hash before the build, so that the CSS hash changes with it. The font keeps its
# name: if the font file changes, give it a new name by hand.
set -e
cd "$(dirname "$0")"
rm -rf dist .stage
# The page links its files by name, so the code and the assets go side by side before the build.
mkdir .stage
cp -r src/. assets/. .stage/
grain="grain-$(shasum -a 256 .stage/grain.webp | cut -c1-8).webp"
mv .stage/grain.webp ".stage/$grain"
for text in .stage/index.html .stage/styles.css; do
  sed "s|grain\.webp|$grain|g" "$text" >"$text.new"
  mv "$text.new" "$text"
done
bun build .stage/index.html --minify --outdir=dist --external '*.woff2' --external '*.webp'
cp -r .stage/fonts .stage/grain-*.webp .stage/robots.txt .stage/sitemap.xml .stage/preview.png .stage/favicon.ico .stage/_headers dist/
rm -rf .stage
