# Agent OS website

The marketing page for a general audience. Plain HTML and CSS, one tiny script (the copy button). It has a build step.

## Build

You need [Bun](https://bun.com) (and `shasum`, which macOS has).

```sh
cd website
sh build.sh           # makes dist/
```

`build.sh` does this:

1. Copies `src/` and `assets/` side by side into a temporary folder.
2. Puts a hash in the name of the grain image and updates the links to it.
3. Runs `bun build`, which minifies the CSS and puts a hash in the names of the CSS, JS, logo and PNG icon. It does not minify the HTML.
4. Copies the other files (font, `robots.txt`, `_headers` and so on) into `dist/`.

Do not edit `dist/`. The next build removes it.

## Preview and deploy

`wrangler` runs the build for you.

```sh
cd website
npx wrangler dev      # see it on your computer
npx wrangler deploy   # put it live
```

The repository is connected to Cloudflare, so a merge to `main` deploys it. After a change, restart `wrangler dev` to build again.

`_headers` sets the browser cache. The page is checked on each visit; files with a hash in the name are kept for 1 year. The font keeps its name: if you change the font file, give it a new name.

## Files

`src/` holds the code, `assets/` holds the pictures and the font, and the build writes `dist/`. Link an asset by its name only (`logo.svg`, not `../assets/logo.svg`): the build puts both folders side by side.

| File                                       | What it is                                                                      |
| :----------------------------------------- | :------------------------------------------------------------------------------ |
| `src/index.html`                           | All the text and the drawing of the app                                         |
| `src/styles.css`                           | All the styles. Colors are at the top, light and dark                           |
| `src/robots.txt`, `src/sitemap.xml`        | For search engines                                                              |
| `assets/logo.svg`                          | A copy of the app logo                                                          |
| `assets/favicon.png`, `assets/favicon.ico` | The icon for Google and for old tools                                           |
| `assets/preview.png`                       | The 1200x630 picture for social previews. Make it again if the headline changes |
| `assets/fonts/`                            | Mona Sans, cut down to English letters                                          |
| `assets/grain.webp`                        | Fine noise, so that the long gradients show no bands                            |
| `build.sh`, `src/_headers`                 | The build and the cache rules. The output is `dist/`                            |
| `wrangler.jsonc`                           | Cloudflare Workers settings                                                     |

## When facts change

- Title and description: change them in the `<head>` (meta, Open Graph and JSON-LD).
- Address: change `canonical`, `og:url`, `og:image`, both JSON-LD blocks, `robots.txt` and `sitemap.xml`.
- Product facts: the page must agree with `docs/handbook.md`.
- Do not write "free" or "open source" until the repository has a license.
