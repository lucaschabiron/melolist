# MeloList design system

Liner Notes is the selected direction. The typography, layout and palette are in review. [Candidate variables](design-tokens.css) are isolated from production. Keep the existing monochrome Accord lockup. Omit the decorative red disc and blue lines from the original study.

## Liner Notes studies

| | B1 · Revue | B2 · Index | B3 · Livret |
|---|---|---|---|
| Headings | Instrument Serif with an italic accent | Geist with Instrument Serif Italic for artist names and selected words | Newsreader Italic |
| Reviews | Instrument Serif lead and Geist body | Italic quote and Geist body | Newsreader for continuous reading |
| Layout | Double rules and a jacket with a visible record on album pages | Flat color across the heading, compact navigation and clear section labels | Aligned artwork and text columns with generous leading |
| Starting palette | Griotte | Tilleul | Minuit |

The three layouts and five palettes can be evaluated independently. Apply one value each for `data-layout` and `data-palette` in the study. Use the same records across trials. Compare Griotte, Tilleul, Minuit, Azur and Safran on settings, an album, a long review, the feed and a populated library. An accent serif should add emphasis without competing with album art. Keep numbers, navigation, field labels and controls in Geist across all trials.

## Shared foundations

- Keep the Accord lockup proportions and the transparent system-aware favicon. Keep photos and jackets in their original colors.
- Use Geist at 15–16 px for controls and body copy, 13–14 px for metadata and 17–18 px for Geist reviews or 19–22 px for Newsreader reviews. Aim for 55–70 characters per text line. Use the chosen heading treatment consistently. Use sentence case for actions, artist names as credited and tabular digits for scores.
- Start on a 4 px grid. Use 8 px between related inline items, 12–16 px between controls, 24–32 px between sections and up to 48 px above a page heading. Limit the main reading layout to 1120 px with about 5% side margins. Use whitespace and one rule between sections. Reserve filled surfaces for inputs, overlays and selections.
- Keep headers typographic. Reserve the optional vinyl treatment for album art and hide the decorative disc from assistive technology. Leave photos, album grids and reading areas free of glows, gradients and overlaid decoration.
- Keep the existing English interface copy consistent across screens. Use short verbs on buttons. Describe what happened and how to recover on errors.

## Color and state contract

Use the semantic variables in [design-tokens.css](design-tokens.css). Shared components consume the same roles on every route.

| Variables | Use |
|---|---|
| `--bg`, `--surface` | Page and raised controls |
| `--text`, `--muted` | Primary text and supporting copy |
| `--action`, `--on` | Action fill and foreground. Also use action on the canvas for active links and keyboard focus |
| `--accent`, `--love` | Star and score, heart and favorite state. Keep both controls independent |
| `--line`, `--edge` | Decorative separators and perceivable control boundaries respectively |
| `--danger` | Explicit destructive labels and error text. Pair with a message and an appropriate icon |
| `--radius`, `--cover` | Controls and covers. Only avatars are circular by default |

Give each form one primary action. Use plain text or an icon with a verb for secondary actions. Use a filled heart and pressed state for favorites, a check for success, a line or shape plus current state for selected tabs. Keep focus visible with a 3 px outline and 3 px offset. For disabled controls use native disabled semantics and an explanation when the reason is unclear. During loading preserve geometry, mark the region busy and keep the action label readable. On failure retain input and offer retry. Announce results in a status region.

Target at least 4.5:1 for normal text and 3:1 for interactive boundaries. The lowest measured contrast across the three palettes on both canvas and surface is 5.07:1 for secondary text and 3.36:1 for edges. Primary label contrast is at least 6.56:1. Recheck after changes. Aim for 44 px touch targets. Keep transitions around 150–180 ms, preserve control positions and respect reduced motion.

## Screen patterns

- **Settings and profiles.** A circular photo sits directly on the canvas. Use a solid initial with a contrasting letter when missing. Place Change photo and Remove beside it. Keep four pinned records in order, four across on desktop and two by two on phones. Reordering works with buttons and keyboard. Keep privacy and account separate from the public profile.
- **Home.** Put activity first and suggestions to the right on desktop. Use Following when friends have posted, Community otherwise. Keep the two paging controls in fixed positions independent of title length. Retain the feed filter and reading position on return.
- **Library and search.** Use a square jacket with title, artist and score underneath. Preserve full titles in accessible names. Use six columns on wide screens, four on tablets and two on phones. Use a flat fallback with an album glyph. Give search results an explicit category. Separate people, artists and releases.
- **Albums, artists and reviews.** Lead with the cover or photo, title and artist. Give long reviews a comfortable reading measure. Keep the rating, favorite and collection independent. Preserve separate dated reviews for the same album. Use the same album tile and review actions as on Home.
- **Navigation and overlays.** Keep Home, Library, Reviews, search and avatar in the same order. Return focus to the trigger when a dialog closes. Use Escape to dismiss. Keep labels visible or provide accessible names on compact controls.

## Applying the selected direction

1. Record the choice here and promote one set of variables into `apps/web/app/globals.css`. Load the chosen local font through the root layout and use its CSS variable. Keep its license with the asset.
2. Start with `apps/web/app/(app)/_components/primitives.tsx`, the shared header and settings. Consolidate Avatar, AlbumTile, Rating, Favorite, Button, Tabs and Field before migrating each page. Replace route-specific colors at the component boundary.
3. Check 320, 390, 768, 900 and 1280 px, keyboard focus, reduced motion, missing artwork, long names, private profiles, empty results and errors. Test the fixed carousel arrows after changing records. Compare a populated view with an empty one.
4. Update this document and the role definitions together when introducing a shared pattern. Keep page-level CSS focused on layout.
