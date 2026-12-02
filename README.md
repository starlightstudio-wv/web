# Starlight Studio website

The starlightstudio.cc website, built with [Astro](https://astro.build), edited with [Pages CMS](https://pagescms.org), and hosted on GitHub Pages.

## Editing content (no code needed)

1. Go to <https://app.pagescms.org> and sign in (or use the email invitation you received).
2. Open this repository and choose a section in the sidebar: **News**, **Workshops**, **Resources & games**, **Projects**, **About page** or **Site settings**.
3. Fill in the form, upload images, and click **Save**.
4. The site rebuilds automatically, and changes are live in about 1–2 minutes.

Tips:

- **Workshops** update on their own from their dates: *Upcoming* before the first session, *In progress* between the first and last session, and *Past* after the last. Set a **Registration deadline** to allow late sign-ups up to a certain day; after that day the Register button changes to *Registration closed*. With no deadline, registration stays open until the last session. The site rebuilds every night around 4 am Eastern, so changes take effect early the morning after the date. (To close registration at an exact time, also close the form in Zeffy.)
- Set **Draft** on anything that isn't ready. It's saved but not shown.
- See **Images** below for the right image size.
- Every change is saved in the site's history, so mistakes can be undone.

## Images

Images are **never cropped**. Every image is shown whole:

- **On cards** (news, projects, homepage), images sit in a 16:9 frame. A 16:9 image fills the frame exactly. A square or tall image (like a book cover) is centered with a light gray background on either side.
- **At the top of a post or project page**, the image is shown at its own shape, up to 720 px wide and 640 px tall. It's never stretched larger than its real size.

| | Recommended |
| --- | --- |
| Shape | Landscape, **16:9** (fills cards edge to edge) |
| Size | **1600 × 900 px**. At least 1200 px wide, or it will look soft on large screens |
| Format | **JPG** for photos. **PNG** only for graphics, logos or images that need a transparent background |
| File size | Under **500 KB**. Phone photos are often 3–5 MB; resize them first (on a Mac: open in Preview → Tools → Adjust Size) |
| Margins | Crop away empty borders or transparent padding before uploading, so the subject fills the image |
| File name | Lowercase words with dashes, e.g. `pumpkin-patch-2026.jpg` |

**News posts can use two images:** *Image* appears at the top of the post, and the optional *Card image* replaces it on the post's card (homepage and News page). Leave *Card image* empty to use the same image in both places. A card image looks best at 16:9.

Square and tall images (book covers, posters, flyers) are fine. They'll look best at least 1200 px tall.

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
