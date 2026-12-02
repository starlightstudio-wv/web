// Recent earthquakes a seismograph station likely recorded.
//
// At build time (every night, see the deploy workflow) this fetches the last 30 days of
// M2.5+ earthquakes from the USGS, keeps the ones large or close enough to show up on a
// Raspberry Shake RS1D, and estimates when the first waves reached the station.
// USGS earthquake data is public domain. No seismograph data is fetched or re-served here.

const FEED = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_month.geojson';

export interface Quake {
  id: string;
  title: string;
  place: string;
  mag: number;
  depthKm: number;
  time: Date;
  arrival: Date;
  travelMin: number;
  throughCore: boolean;
  distanceKm: number;
  url: string;
}

// Likely-to-be-visible rule for a short-period vertical geophone (RS1D) at a quiet site.
// Raspberry Shake's own guide: about M2 at 50 miles, M4 at 300 miles; only large quakes far away.
const visible = (mag: number, km: number) =>
  (km <= 100 && mag >= 2.5) || (km <= 500 && mag >= 4) || (km <= 2500 && mag >= 5) || mag >= 6;

function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number) {
  const r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}

// Approximate first-arrival (P wave) travel time in minutes for a shallow earthquake,
// by distance in degrees (from standard Earth travel-time tables, rounded).
const P_TABLE: [number, number][] = [
  [0, 0], [5, 1.2], [10, 2.3], [15, 3.4], [20, 4.5], [25, 5.3], [30, 6.1], [40, 7.6],
  [50, 8.9], [60, 10.1], [70, 11.1], [80, 12.0], [90, 12.9], [100, 13.7],
];
function travelMinutes(deg: number) {
  if (deg > 100) return { minutes: 19.5, throughCore: true }; // P wave through Earth's core (PKP)
  for (let i = 1; i < P_TABLE.length; i++) {
    const [d1, t1] = P_TABLE[i - 1];
    const [d2, t2] = P_TABLE[i];
    if (deg <= d2) return { minutes: t1 + ((t2 - t1) * (deg - d1)) / (d2 - d1), throughCore: false };
  }
  return { minutes: 13.7, throughCore: false };
}

export async function getRecentQuakes(lat: number, lon: number, limit = 12): Promise<Quake[] | null> {
  let data: any;
  try {
    if (process.env.QUAKES_FIXTURE) {
      const { readFile } = await import('node:fs/promises');
      data = JSON.parse(await readFile(process.env.QUAKES_FIXTURE, 'utf8'));
    } else {
      const res = await fetch(FEED, { signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`USGS feed returned ${res.status}`);
      data = await res.json();
    }
  } catch (err) {
    console.warn(`[quakes] Could not load the USGS feed: ${err}`);
    return null; // the page shows a short "couldn't load" note instead
  }

  return (data.features ?? [])
    .filter((f: any) => f?.properties?.type === 'earthquake' && typeof f.properties.mag === 'number')
    .map((f: any): Quake => {
      const [qLon, qLat, depth] = f.geometry.coordinates;
      const km = distanceKm(lat, lon, qLat, qLon);
      const { minutes, throughCore } = travelMinutes(km / 111.195);
      const time = new Date(f.properties.time);
      return {
        id: f.id,
        title: f.properties.title,
        place: f.properties.place ?? 'Unknown location',
        mag: f.properties.mag,
        depthKm: depth,
        time,
        arrival: new Date(time.valueOf() + minutes * 60000),
        travelMin: minutes,
        throughCore,
        distanceKm: km,
        url: f.properties.url,
      };
    })
    .filter((q: Quake) => visible(q.mag, q.distanceKm))
    .sort((a: Quake, b: Quake) => b.time.valueOf() - a.time.valueOf())
    .slice(0, limit);
}
