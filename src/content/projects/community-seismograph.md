---
title: Community Seismograph
status: Active
summary: A Raspberry Shake seismograph at the Shepherd University Farm that listens to the ground around the clock, from passing tractors to earthquakes on the other side of the world.
order: 2
seismicStation: AM.R5D61
stationLatitude: 39.42
stationLongitude: -77.8
---

## About the station

| | |
| --- | --- |
| Instrument | Raspberry Shake RS1D seismograph (one vertical geophone) |
| Location | Shepherd University Farm, near Shepherdstown, West Virginia |
| Installation | Below ground in a watertight container |
| Measures | Up-and-down ground motion, 100 times a second |
| Online since | November 2025 |
| Station code | AM.R5D61 (network AM, station R5D61) |

The seismograph is part of the worldwide Raspberry Shake network, thousands of community-run stations that share their recordings publicly. Ours is buried because the ground a few feet down is quieter: it's sheltered from wind and from daily temperature swings, which would otherwise show up as noise.

## How to read the recording

The line shows the ground moving up and down. Most of the time it's a gentle fuzz, and that fuzz is full of stories.

- **People and machines.** Tractors, trucks, footsteps and farm work make short, sharp bursts. The recording is usually busier on weekday daytimes than at night or on Sundays. See if you can spot the pattern.
- **Weather.** Wind and heavy rain make the line thicker for hours at a time.
- **Earthquakes.** These look different: a sudden start, then a pattern that builds and slowly fades.

An earthquake recording has three main parts:

1. **P waves** arrive first. They push and pull the rock like a slinky, and they're the fastest seismic waves.
2. **S waves** arrive next, usually bigger. They shake the rock side to side.
3. **Surface waves** come last and roll along Earth's surface. From a distant earthquake, these can keep the line moving for many minutes.

**Try this: how far away was it?** For a nearby earthquake, time the gap between the P wave and the S wave in seconds and multiply by 8. That's roughly the distance in kilometers (multiply by 5 for miles). The waves travel at different speeds, so the farther they go, the more the S wave falls behind.

## What it can detect

The seismograph is most sensitive to fairly quick vibrations, so it hears nearby earthquakes best. As a rough guide from Raspberry Shake, a sensor like this can pick up a magnitude 2 earthquake about 50 miles away, or a magnitude 4 about 300 miles away. From across the world, only large earthquakes (around magnitude 6 and up) usually come through.

Earthquakes are uncommon in the Eastern Panhandle, but they do happen in the region. The magnitude 5.8 earthquake near Mineral, Virginia, in 2011 was felt across this area. Older, colder rock in the eastern U.S. carries earthquake waves a long way. So a quiet week on the seismograph is normal, not a sign that it's broken.

## Explore the data yourself

The recordings belong to the Raspberry Shake network, and anyone can explore them for free using Raspberry Shake's own tools:

- **On the map:** [StationView](https://stationview.raspberryshake.org/#/?net=AM&sta=R5D61) shows our station among thousands worldwide, with recent earthquakes.
- **Live, in a browser:** see our station in [DataView](https://dataview.raspberryshake.org/#/AM/R5D61/00/EHZ).
- **On your phone:** install the free **ShakeNet** app for iPhone or Android and add **R5D61** to your favorites. On the **Events** tab, tap an earthquake, then tap R5D61 at the bottom of the screen to see its waves arriving at our station. For an earthquake that just happened, the app shows when the P and S waves should arrive, so you can watch them live.
- **For classrooms:** **Swarm** is a free desktop program for scrolling back through past recordings day by day. The [Raspberry Shake manual](https://manual.raspberryshake.org/) explains how to connect it.
- **For programmers:** download recordings with Python and ObsPy from Raspberry Shake's data service. Data becomes available about 30 minutes after it's recorded, up to 24 hours per request.

```python
from obspy import UTCDateTime
from obspy.clients.fdsn import Client

client = Client("https://data.raspberryshake.org")
start = UTCDateTime("2026-12-01T12:00:00")  # times are UTC
stream = client.get_waveforms("AM", "R5D61", "00", "EHZ", start, start + 3600)
stream.plot()
```

Data from the Raspberry Shake network is provided under [Raspberry Shake's license](https://shop.raspberryshake.org/license/). If you use it in published work, please cite the network: DOI [10.7914/SN/AM](https://doi.org/10.7914/SN/AM).
