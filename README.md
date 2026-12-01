# Starlight Studio website

The starlightstudio.cc website, built with [Astro](https://astro.build), edited with [Pages CMS](https://pagescms.org), and hosted on GitHub Pages.

## Editing content (no code needed)

1. Go to <https://app.pagescms.org> and sign in (or use the email invitation you received).
2. Open this repository and choose a section in the sidebar: **News & stories**, **Workshops**, **Resources & games**, **Projects**, **About page** or **Site settings**.
3. Fill in the form, upload images, and click **Save**.
4. The site rebuilds automatically, and changes are live in about 1–2 minutes.

Tips:

- **Workshops** move from *Upcoming* to *Past* on their own after the last session date. The site rebuilds every night to keep this current.
- Set **Draft** on anything that isn't ready. It's saved but not shown.
- Photos straight from a phone are large. If you can, resize them to about 2000 px wide before uploading.
- Every change is saved in the site's history, so mistakes can be undone.

## Where things live

| What | Where |
| --- | --- |
| News posts | `src/content/news/` |
| Workshops | `src/content/workshops/` |
| Resources & games | `src/content/resources/` |
| Projects | `src/content/projects/` |
| About page | `src/pages/about.md` |
| Site settings (contact email, Zeffy links, banner) | `src/data/site.json` |
| Uploaded images and files | `public/media/` |
| Hand-built HTML (games, lessons, mini market) | `public/` (e.g. `public/arcade/…`, `public/learn/…`) |
| Logos for the web (resized from the originals in the project's `graphics/` folder) | `public/brand/` |
| Page templates | `src/pages/`, `src/components/`, `src/layouts/` |
| Styles | `src/styles/global.css` |
| CMS forms | `.pages.yml` |
| Old WordPress URL redirects | `astro.config.mjs` |

## Starlight Studio Arcade

Resources with **Starlight Studio Arcade** turned on get an Arcade tag in the catalog, can be filtered by the *Collection* filter, and are listed in the dark Arcade section on the homepage. Turn it on for games and lessons published under the Arcade brand.

## Working on the code

```sh
npm install
npm run dev      # local preview at http://localhost:4321
npm run build    # production build into dist/
```

## One-time setup

1. **GitHub Pages:** in the repository go to Settings → Pages and set **Source** to **GitHub Actions**.
2. **Preview domain:** verify `starlightstudio.cc` under your GitHub account (Settings → Pages → Add a domain) *before* changing DNS. Then in the repository's Settings → Pages, set the custom domain to `new.starlightstudio.cc`.
3. **DNS:** at your domain registrar, add a CNAME record `new` → `starlightstudio-wv.github.io`. Leave everything else alone for now. When the certificate is ready, turn on **Enforce HTTPS**. This can take up to 24 hours.
4. **Pages CMS:** sign in at app.pagescms.org with GitHub, open this repository, and invite editors by email from its settings.

## Launch checklist (switching starlightstudio.cc to this site)

- [ ] All WordPress content moved over (replace the interim post text marked `<!-- Interim text -->`).
- [ ] Hand-built files copied into `public/`: `learn/physics1-semester-review.html`, `arcade/lemonade-zombies-app/`, `minimarket/`.
- [ ] A day or two before: lower the TTL on the domain's A records to 300 seconds.
- [ ] Freeze WordPress edits and do a final content check.
- [ ] Change `site` in `astro.config.mjs` to `https://starlightstudio.cc` and `public/CNAME` to `starlightstudio.cc`.
- [ ] In Settings → Pages, change the custom domain to `starlightstudio.cc`.
- [ ] At the registrar, replace the apex A records with GitHub's: `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`. Add a `www` CNAME → `starlightstudio-wv.github.io`. **Do not touch MX (email) records.**
- [ ] Once HTTPS is available, turn on **Enforce HTTPS**.
- [ ] Keep the Azure server running for a few weeks as a fallback. Pointing the A records back restores the old site.
