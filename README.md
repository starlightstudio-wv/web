# Starlight Studio website

The starlightstudio.cc website, built with [Astro](https://astro.build), edited with [Pages CMS](https://pagescms.org), and hosted on GitHub Pages.

## Editing content (no code needed)

1. Go to <https://app.pagescms.org> and sign in (or use the email invitation you received).
2. Open this repository and choose a section in the sidebar: **News**, **Workshops**, **Resources & games**, **Projects**, **About page** or **Site settings**.
3. Fill in the form, upload images, and click **Save**.
4. The site rebuilds automatically, and changes are live in about 1–2 minutes.

Tips:

- **Workshops** are described once and can run many times. Each run is an **offering** with its own dates, schedule, location, instructors, cost, Zeffy link and optional registration deadline. To run a workshop again, open it and add a new offering. Don't edit the old one; past offerings are kept and listed on the workshop's page under *Offered before*. Each offering updates on its own from its dates: *Upcoming* before the first session, *In progress* until the last, then it moves into the history. A **Registration deadline** allows late sign-ups up to a certain day; after that day the Register button changes to *Registration closed*. With no deadline, registration stays open until the last session. The site rebuilds every night around 4 am Eastern, so changes take effect early the morning after the date. (To close registration at an exact time, also close the form in Zeffy.)
- Set **Draft** on anything that isn't ready. It's saved but not shown.
- See **Images** below for the right image size.
- Every change is saved in the site's history, so mistakes can be undone.

## License and credits

Lessons and games are licensed **CC BY-NC-SA 4.0** (free to use, share and adapt for non-commercial purposes; adaptations must keep the same license). See [LICENSE.md](LICENSE.md). The *Using our materials* page explains this for visitors, and the site footer says it on every page. Each resource has a **Creator** and **License** in Pages CMS, shown on its card.

Each lesson or game file should also carry the license itself, so it travels with the file:

- in the `<head>`: `<link rel="license" href="https://creativecommons.org/licenses/by-nc-sa/4.0/">`
- in its visible credit or about screen: "© 2026 Starlight Studio · starlightstudio.cc · Licensed CC BY-NC-SA 4.0" (linked to the license)

Add these to the lesson and game templates so new ones include them automatically.

The full step-by-step guide, with copy-paste snippets, is the *Starlight Studio: License and Credits Guide* (https://claude.ai/artifact/Uc366aR5ghrnH4MQQK9jpi). Lessons and games credit their creator by name, e.g. "Lesson by Jeff Groff".

## Link previews (Facebook and others)

When someone shares a link to the site, the preview uses:

- **Title:** the page's title. For the homepage it's "Starlight Studio · " followed by the **Homepage headline** from Site settings, so changing the headline changes the preview too.
- **Description:** a post's or page's summary. For the homepage it's the **Homepage intro** from Site settings.
- **Picture:** the post's or page's image if it has one; otherwise the Starlight Studio logo (`public/brand/share-image.png`).

Facebook remembers previews for a while. After a change, paste the link into Facebook's Sharing Debugger (developers.facebook.com/tools/debug) and click **Scrape Again** to refresh it.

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
| Courses (ordered lesson lists, at `/courses/<file name>/`) | `src/content/courses/` |
| About page | `src/pages/about.md` |
| Site settings (contact email, Zeffy shop link, Stripe donation links, banner) | `src/data/site.json` |
| Uploaded images and files | `public/media/` |
| Hand-built HTML (games, lessons, mini market) | `public/` (e.g. `public/arcade/…`, `public/learn/…`) |
| Class resources (Jeff Groff's materials for his own students: no Starlight branding, `noindex`, never given a card or linked from any page) | `public/class/` |
| Logos for the web (resized from the originals in the project's `graphics/` folder) | `public/brand/` |
| Page templates | `src/pages/`, `src/components/`, `src/layouts/` |
| Styles | `src/styles/global.css` |
| CMS forms | `.pages.yml` |
| Old WordPress URL redirects | `astro.config.mjs` |

## Starlight Studio Arcade and Starlight Studio Learn

Resources can belong to a **Collection**: *Starlight Studio Arcade* for games, or *Starlight Studio Learn* for lessons and other learning activities. A resource in a collection gets that collection's tag in the catalog (black with rainbow squares for Arcade, outlined with rainbow dots for Learn) and appears in the catalog's *Collection* filter. It's also listed in that collection's section on the homepage: dark with the white Arcade logo, and light with the color Learn logo. Leave Collection empty for resources that aren't published under either brand.

## Courses

A **course** is a set of lessons meant to be taken in order, like the GIS course at `/courses/gis/`. Each course is one file in `src/content/courses/` (the *Courses* form in Pages CMS), with its lessons listed in order and an introduction. The `/courses/` page lists every course. To show a course in Resources too, add a resource card with type *Course* that links to its page. The lesson files themselves go in a folder under `public/learn/`, such as `public/learn/gis/`, and don't get their own resource cards.

## Community Seismograph

The seismograph's project page mostly runs itself:

- **Live recording:** an embed of Raspberry Shake's own live view for station AM.R5D61.
- **Recent earthquakes:** every night the site checks the U.S. Geological Survey's list of earthquakes from the last 30 days and shows the ones large or close enough to have shown up on the seismograph, with an estimate of when their waves reached the farm. If the USGS can't be reached, the page says so and tries again the next night.
- **Notable earthquakes:** when one is worth talking about, write a regular **News** post (category *Science*, with a screenshot from DataView or the ShakeNet app) and set **Related project** to *Community Seismograph*. It then appears both in News and on the project's page.

Any project can get the live view and earthquake list by filling in **Raspberry Shake station**, **Station latitude** and **Station longitude** in Pages CMS.

We never store or re-serve Raspberry Shake recordings on this site. Their license doesn't allow it, so the page links to Raspberry Shake's own tools instead. Screenshots in news posts are fine.

## Working on the code

```sh
npm install
npm run dev      # local preview at http://localhost:4321
npm run build    # production build into dist/
```

## One-time setup

1. **GitHub Pages:** in the repository go to Settings → Pages and set **Source** to **GitHub Actions**.
2. **Domain:** `starlightstudio.cc` is verified in the organization's Settings → Pages, and set as the custom domain in the repository's Settings → Pages. (During the build it was previewed at `new.starlightstudio.cc`.)
3. **DNS:** at your domain registrar, add a CNAME record `new` → `starlightstudio-wv.github.io`. Leave everything else alone for now. When the certificate is ready, turn on **Enforce HTTPS**. This can take up to 24 hours.
4. **Pages CMS:** sign in at app.pagescms.org with GitHub, open this repository, and invite editors by email from its settings.

## Launch checklist (switching starlightstudio.cc to this site)

- [ ] All WordPress content moved over (replace the interim post text marked `<!-- Interim text -->`).
- [ ] Hand-built files copied into `public/`: `arcade/lemonade-zombies-app/`, `minimarket/`.
- [ ] A day or two before: lower the TTL on the domain's A records to 300 seconds.
- [ ] Freeze WordPress edits and do a final content check.
- [ ] Change `site` in `astro.config.mjs` to `https://starlightstudio.cc` and `public/CNAME` to `starlightstudio.cc`.
- [ ] In Settings → Pages, change the custom domain to `starlightstudio.cc`.
- [ ] At the registrar, replace the apex A records with GitHub's: `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`. Add a `www` CNAME → `starlightstudio-wv.github.io`. **Do not touch MX (email) records.**
- [ ] Once HTTPS is available, turn on **Enforce HTTPS**.
- [ ] Keep the Azure server running for a few weeks as a fallback. Pointing the A records back restores the old site.
