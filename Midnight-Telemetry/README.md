# Midnight Telemetry

Explore cybersecurity reports on a rotating globe. Drag to rotate, scroll or pinch to zoom, and select a route, marker or report to inspect it. Ships are decorative.

## Run locally

From the repository root on Windows, run `py -m http.server 8000` and open http://localhost:8000. On macOS or Linux use `python3 -m http.server 8000`. The site uses plain HTML, CSS and JavaScript and needs no build or API key.

## Explore

The demo starts with several fictional reports and releases three more over 32 seconds. Replay restarts the sequence. The six time windows are relative to the demo snapshot and include older sample reports. The clock in the footer shows current UK time. Major incidents opens a separate, all-time collection with dates and links to original sources. Its markers show an affected region. Dates may represent public disclosure or an official update, as described in each card.

Two known related endpoints give a route. A single known location gives a point. Reports with no known location stay in the list. Red marks major severity. Neon colours distinguish malware (including ransomware), intrusion, disruption and data exposure.

## Project layout

- `index.html` is the entry point for GitHub Pages.
- `assets/globe.js` renders the globe and handles interaction.
- `assets/globe.css` styles the desktop and mobile views.
- `data/events.json` supplies the demo and is the handover point for the collector.
- `data/archive.json` holds sourced historical case files.

## Python collector roadmap

I plan to write the Python collector myself, with guidance in chat. It will read public reports, preserve their sources, handle duplicates and export events for this interface. The current release contains a demo and a curated historical archive.

To test the handover, change the destination of “Repeated SSH logins” to Paris in events.json and reload. Set its origin to null to see a single point. Set both endpoints to null to keep only the feed entry.

A collector can write the same structure with mode set to "snapshot". asOf is the timezone-aware timestamp of the latest successful collection. Event times use ISO 8601 with an explicit offset. Each event has a unique id, title, description, category, severity, time, origin and destination. Use an existing category from the sample and severity "standard" or "major". Supply optional publisher and https URL for attribution. Location names refer to the locations dictionary, which stores [longitude, latitude] in degrees. Use null for missing endpoints. Keep the archive's England and United States entries in the location dictionary. Only pair endpoints when the source documents a relationship. Publish the generated JSON alongside the site.

## Publish

Extract the ZIP and copy the contents of Midnight-Telemetry into the repository root so index.html is at the top level. Commit and push. Configure GitHub Pages to publish from main and the root folder.

Created by Norbert Adamiak. The globe interface was developed with AI assistance.

## Map layers

With Borders enabled, hover over a country to reveal its outline and capital. On touchscreens, press and hold, then lift to clear the overlay. Select a report to replay its 0.4-second packet and 4.5-second fading trail. Geography is bundled locally from Natural Earth country geometry and populated places (public domain, naturalearthdata.com). D3 renders the globe projection and is distributed with its licence in assets/.

Cities lists smaller reports with a known endpoint within 100 km of the selected city. Distances are approximate great-circle distances to the nearest reported endpoint. Major incidents has a separate collection including sourced historical cases and any clearly labelled major demo events.

Countries ranks known report destinations in the selected window and category. Up to ten countries with positive counts lead, followed by all remaining countries alphabetically. Ties use alphabetical order. The geographic fill, dots and hover outlines derive from the same country polygons.
