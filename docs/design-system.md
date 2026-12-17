# MeloList design system

Draft for design review. The common rules below apply across the web app. The three visual directions are alternatives awaiting a choice. The [candidate variables](design-tokens.css) are isolated from production.

## Visual directions

| | A · Face B | B · Liner Notes | C · FM |
|---|---|---|---|
| Character | Independent record shop | Printed music review | Late-night radio |
| Canvas and type | Plum and cream | Paper and brown ink | Navy and ice |
| Action / rating / favorite | Lilac / apricot / rose | Brick / blue / brick | Lime / cyan / pink |
| Display | Bricolage Grotesque 800, 44–68 px | Instrument Serif Italic 400, 58–88 px | Anton 400, uppercase, 45–76 px |
| Signature | Underlined title and illustrated vinyl with headphones | Blue staff lines crossing a red record | Cyan and lime waveform |
| Settings on desktop | Left navigation, profile and pins together | Profile at left, pins at right | Pins at left, profile at right |

**Recommendation: A.** The warm mark carries through from the current identity. Lilac distinguishes actions from ratings. Reserve the illustrated record for the welcome screen, empty states and occasional headers. The prototype repeats it to compare scale across pages. For dense views, a short underline is enough.

## Shared foundations

- Keep the Accord lockup proportions and the transparent system-aware favicon. Keep photos and jackets in their original colors.
- Use Geist at 15–16 px for controls and body copy, 13–14 px for metadata and 17–18 px for reviews. Aim for 55–70 characters per text line. Use the display family for the page title. Use sentence case for actions, artist names as credited and tabular digits for scores.
- Start on a 4 px grid. Use 8 px between related inline items, 12–16 px between controls, 24–32 px between sections and up to 48 px above a page heading. Limit the main reading layout to 1120 px with about 5% side margins. Use whitespace and one rule between sections. Reserve filled surfaces for inputs, overlays and selections.
- Keep a single illustration near the page title or in an empty state. Hide decorative SVGs from assistive technology. Scale them down or omit them before squeezing labels. Leave photos, album grids and reading areas free of glows, gradients and overlaid decoration.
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
