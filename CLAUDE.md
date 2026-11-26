# Broadcast Brewing project notes

This is a buildless static site. Read `README.md` for the preview command, page map, and integration status.

- Use the shared palette in `styles.css`: signal blue `#1f414d`, cream `#efebdd`, and golden `#dfa048`. Headings use Zilla Slab and body copy uses Outfit.
- The homepage uses one patio photograph, a transparent header over the dark sky, one On Draft list with the B/B mark beside Broadcast beers, and a radio tower silhouette behind the tap list.
- The homepage displays the current Sunday-to-Saturday week. The full calendar lives on its own page and is linked in the footer.
- The footer scrolls with the page. Its content and destinations match across the home, calendar, and club pages. When editing the footer, update all three HTML files.
- On the club page, clicking or tapping either card face flips the card. Keep keyboard controls and reduced-motion support. The phone link on the back acts independently.

For changes, preview affected pages over HTTP and run `node --check` on any JavaScript files you edit.
