// @ts-check
import { defineConfig } from 'astro/config';

// The site's public address (used for canonical links and social previews).
export default defineConfig({
  site: 'https://starlightstudio.cc',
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
    '/index.php/learn': '/learn/',
    '/index.php/starlight-arcade': '/arcade/',
    '/index.php/lemonade-and-zombies': '/arcade/',
    '/index.php/projects': '/projects/',
    '/index.php/starlight-rtk-base-station': '/projects/rtk-base-station/',
    '/index.php/about': '/about/',
    '/index.php/donate': '/support/',

    // Resources became Learn, Apps, and Arcade, and the list of courses moved into Learn.
    '/resources': '/learn/',
    '/courses': '/learn/',
  },
});
