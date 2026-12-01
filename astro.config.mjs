// @ts-check
import { defineConfig } from 'astro/config';

// While the new site is being built it is served at new.starlightstudio.cc.
// At launch, change `site` to https://starlightstudio.cc and update public/CNAME.
export default defineConfig({
  site: 'https://new.starlightstudio.cc',
  trailingSlash: 'always',

  // Old WordPress addresses → new pages, so existing links and search results keep working.
  redirects: {
    '/index.php/2026/09/03/pumpkin-patch-fundraiser': '/news/pumpkin-patch-fundraiser/',
    '/index.php/2026/05/22/the-rocinante-in-wonderland-a-yellowstone-story': '/news/the-rocinante-in-wonderland-a-yellowstone-story/',
    '/index.php/2026/01/16/open-letter-preserving-shepherdstown-elementarys-community-legacy': '/news/open-letter-preserving-shepherdstown-elementarys-community-legacy/',
    '/index.php/preserving-shepherdstowns-community-legacy': '/news/open-letter-preserving-shepherdstown-elementarys-community-legacy/',
    '/index.php/workshops': '/workshops/',
    '/index.php/upcoming-workshops': '/workshops/',
    '/index.php/needle-felting': '/workshops/needle-felting/',
    '/index.php/claymation-creations-bringing-stories-to-life': '/workshops/claymation-creations/',
    '/index.php/printmaking-and-collage': '/workshops/printmaking-and-collage/',
    '/index.php/learn': '/resources/',
    '/index.php/starlight-arcade': '/resources/',
    '/index.php/lemonade-and-zombies': '/resources/',
    '/index.php/projects': '/projects/',
    '/index.php/starlight-rtk-base-station': '/projects/rtk-base-station/',
    '/index.php/about': '/about/',
    '/index.php/donate': '/donate/',
  },
});
