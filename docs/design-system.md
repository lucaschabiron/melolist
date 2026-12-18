# MeloList design system · Liner Notes

**B2 · Index, Safran** is the shared visual direction. The [production theme](../apps/web/app/design-tokens.css) defines the palette, sizes and spacing. [Global styles](../apps/web/app/globals.css) provide the page heading, editorial emphasis, focus and motion rules. Use the same roles in Tailwind utilities (`bg-canvas`, `text-ink`) and CSS modules (`var(--color-canvas)`, `var(--color-ink)`).

## Shared foundations

- Keep the monochrome Accord lockup proportions and the transparent system-aware favicon. Keep photos and jackets in their original colors.
- Reserve the large saffron band for Welcome and music identity pages. Keep titles and names intact in Geist. Use `.index-title` for 32–40 px working page headings and 24–28 px for section titles. Use Instrument Serif Italic for the authored Welcome headline, artist credits and short review excerpts. Use the locally loaded fonts from the root layout.
- Set Geist at 15–16 px for controls and body copy, 13–14 px for metadata and 16–18 px for full reviews. Aim for 55–70 characters per text line. Use sentence case for actions, artist names as credited and tabular digits for scores.
- Start on a 4 px grid. Use 8 px between related inline items, 12–16 px between controls, 24–32 px between sections and up to 48 px above a page heading. Limit the main reading layout to 1120 px with about 5% side margins. Use whitespace and one rule between sections. Reserve filled surfaces for inputs, overlays and selections.
- Keep headers typographic. Reserve the optional vinyl treatment for album art and hide the decorative disc from assistive technology. Leave photos, album grids and reading areas free of glows, gradients and overlaid decoration.
- Keep the existing English interface copy consistent across screens. Use short verbs on buttons. Describe what happened and how to recover on errors.

## Appearance

System follows the device by default. Settings → Account stores a light or dark override in the current browser. The profile menu offers a quick switch. Use the same semantic roles for both palettes. Dark mode uses warm charcoal, a bronze heading band, saffron links and an ivory foreground. Only the monochrome wordmark changes polarity. Keep images and artwork untouched and let native controls inherit the active color scheme.

## Color and state contract

| Role | Use |
|---|---|
| `canvas`, `surface` | Page background and raised controls |
| `saffron`, `tint` | Music identity and subtle highlighted areas |
| `ink`, `muted` | Primary text and supporting copy |
| `action`, `action-hover`, `on-action` | Primary button, hover state and its foreground. Use action on canvas and surface backgrounds for active links, keyboard focus and ratings |
| `track`, `love` | Unfilled score segments and active favorite hearts |
| `line`, `edge` | Decorative separators and interactive control boundaries |
| `danger` | Destructive labels and errors. Pair with a message and an appropriate icon |

Give each form one primary action. Use plain text or an icon with a verb for secondary actions. Use a filled heart and pressed state for favorites, a check for success, a line or shape plus current state for selected tabs. Keep focus visible with a 2 px outline and 3 px offset. For disabled controls use native disabled semantics and an explanation when the reason is unclear. During loading preserve geometry, mark the region busy and keep the action label readable. On failure retain input and offer retry. Announce results in a status region.

Target at least 4.5:1 for normal text and 3:1 for interactive boundaries. Aim for 44 px touch targets. Keep transitions around 150–180 ms, preserve control positions and respect reduced motion.

## Screen patterns

- **Settings and profiles.** A circular photo sits directly on the canvas. Use a solid initial with a contrasting letter when missing. Place Change photo and Remove beside it. Keep four pinned records in order, four across on desktop and two by two on phones. Reordering works with buttons and keyboard. Keep privacy and account separate from the public profile.
- **Home.** Put activity first and suggestions to the right on desktop. Use Following when friends have posted, Community otherwise. Keep the two paging controls in fixed positions independent of title length. Retain the feed filter and reading position on return.
- **Library and search.** Use a square jacket with title, artist and score underneath. Preserve full titles in accessible names. Use six columns on wide screens, four on tablets and two on phones. Preserve jacket geometry when artwork is missing. Give search results an explicit category. Separate people, artists and releases.
- **Albums, artists and reviews.** Lead with the cover or photo, title and artist. Give long reviews a comfortable reading measure. Keep the rating, favorite and collection independent. Preserve separate dated reviews for the same album. Use the same album tile and review actions as on Home.
- **[Rankings](rankings.md).** Use two equal square covers, a short progress indicator and stable controls. Keep the current order alongside the duel on wide screens and below it on mobile. Show movement with signed arrows and accessible labels. Reuse the same rows on profiles.
- **Navigation and overlays.** Keep Home, Library, Rankings, search and avatar in the same order. Return focus to the trigger when a dialog closes. Use Escape to dismiss. Keep labels visible or provide accessible names on compact controls.

## Review checklist

1. Check 320, 390, 768, 900 and 1280 px. Compare empty and populated pages. Include long titles, missing artwork and private profiles.
2. Check keyboard focus, reduced motion, dialog dismissal, loading and errors. Switch records repeatedly to verify that both carousel arrows stay in place.
3. Keep the shared theme and this document in sync when introducing a new pattern. Reuse shared components and keep route styles focused on layout.
