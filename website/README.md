# Agent OS website

The marketing page for a general audience. Plain HTML and CSS, no build step, one tiny script (the copy button).

## Preview and deploy

```sh
cd website
npx wrangler dev      # see it on your computer
npx wrangler deploy   # put it live
```

A merge does not deploy it.

## Files

| File                                       | What it is                                                                      |
| :----------------------------------------- | :------------------------------------------------------------------------------ |
| `public/index.html`                        | All the text and the drawing of the app                                         |
| `public/styles.css`                        | All the styles. Colors are at the top, light and dark                           |
| `public/logo.svg`                          | A copy of the app logo                                                          |
| `public/favicon.png`, `public/favicon.ico` | The icon for Google and for old tools                                           |
| `public/preview.png`                       | The 1200x630 picture for social previews. Make it again if the headline changes |
| `public/fonts/`                            | Mona Sans, cut down to English letters                                          |
| `public/grain.webp`                        | Fine noise, so that the long gradients show no bands                            |
| `wrangler.jsonc`                           | Cloudflare Workers settings                                                     |

## When facts change

- Title and description: change them in the `<head>` (meta, Open Graph and JSON-LD).
- Address: change `canonical`, `og:url`, `og:image`, both JSON-LD blocks, `robots.txt` and `sitemap.xml`.
- Product facts: the page must agree with `docs/handbook.md`.
- Do not write "free" or "open source" until the repository has a license.

## Not set up yet

Google Search Console tag and Cloudflare Web Analytics. Each needs a token from the owner.
