# Agent OS website

The marketing page for a general audience. Plain HTML and CSS, one tiny script (the copy button). `build.sh` uses Bun to minify the CSS and add hashes to file names; wrangler runs it for you. You need Bun installed.

## Preview and deploy

```sh
cd website
npx wrangler dev      # see it on your computer
npx wrangler deploy   # put it live
```

A merge does not deploy it. After a change, restart `wrangler dev` to build again.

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
