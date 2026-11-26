# Broadcast Brewing website

This is the current three-page website source. It uses HTML, CSS, and vanilla JavaScript and has no build step or package dependencies.

## Preview locally

From this folder, run:

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Then open http://127.0.0.1:8000/. Serving the folder over HTTP lets the calendar load its `.ics` file.

- `index.html` — Homepage with the patio hero, tap list, and current-week events.
- `calendar.html` — Full calendar.
- `club.html` — Membership tiers, flippable posters, and membership terms.
- `styles.css` and `site.js` — Shared styling and behavior.
- `club.css` and `club.js` — Club cards and interactions.
- `calendar-config.js`, `calendar.js`, and `calendar.ics` — Calendar configuration, rendering, and the bundled feed.

## Integrations

- **Tap list:** The homepage requests the public Arryved menu and has a built-in list for when the request fails.
- **Events:** Both calendar views use the iCalendar feed in `calendar-config.js`, refreshed every five minutes. The bundled feed is empty. A remote feed must allow browser requests from the site, or be served from the same origin.
- **Email signup:** The footer form has validation but is not connected to a mailing list service.
- **Club signup:** Each card links to the brewery's phone number.
