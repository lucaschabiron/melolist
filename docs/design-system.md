# MeloList design system · Liner Notes

**B2 · Index, Safran** carries the cream paper, warm ink, saffron music headers, square jackets and editorial typography of MeloList across the app.

Start with the [interactive gallery](http://localhost:3001/design-system). Run `bun run dev` in `apps/web` and open that URL. The gallery runs only in development. It uses [sample records and the shipping components](../apps/web/app/design-system/examples.tsx). Try a rating, switch between views, edit a note and simulate an error. Open **Type, spacing and shape** for live samples at the current viewport. Only the appearance preference persists.

![The gallery shows an album header, rating controls, the library grid and the color palette.](design-system.jpg)

## Where to make changes

| Concern | Source | Responsibility |
| --- | --- | --- |
| Visual vocabulary | [design-tokens.css](../apps/web/app/design-tokens.css) | Colors, type scale, spacing, radii, motion and responsive dimensions |
| Baseline | [layout](../apps/web/app/layout.tsx) and [global styles](../apps/web/app/globals.css) | Local fonts, theme before paint, skip link, focus and reduced motion |
| Shared interface | [app/_ui](../apps/web/app/_ui) | Accessible markup, behavior, states and shared CSS. Use native HTML where it already supplies the behavior |
| Feature | Route components and CSS modules | Queries, permissions, mutations, wording, domain-specific rows and the arrangement of components |
| Examples and checks | [Gallery](../apps/web/app/design-system) and [browser tests](../apps/web/tests/browser) | Exercise the same controls as the app, including small screens, keyboard and errors |

Import only the component a route needs. Keep a server-rendered page on the server when a small client control can handle the interaction. Avoid importing routes into shared UI. Pass values, actions and content to the component. When a pattern repeats, move the shared behavior and its styles together. Keep the gallery and this guide in sync.

## Visual foundations

**Brand and type.** Keep the monochrome Accord wordmark in proportion and the favicon system-aware. Use Geist for titles, names as credited, controls and reading text. Reserve Instrument Serif Italic for the authored Welcome headline, artist credits and short review excerpts. Keep full reviews in a readable column of about 55–70 characters. Use sentence case for actions, short English verbs and tabular digits for scores.

| Role | Token | Default size at 16 px root |
| --- | --- | --- |
| Working page | `--text-page` | 32–40 px |
| Section / panel | `--text-section`, `--text-panel` | 24–28 / 20–24 px |
| Reading / input | `--text-review`, `--text-input` | 18 / 16 px |
| Body / label / caption | `--text-body`, `--text-label`, `--text-caption` | 15 / 14 / 13 px |

Use the named rem sizes in CSS or the corresponding utilities such as `text-body`. Let text wrap at larger browser font sizes. Reserve smaller labels for secondary information. Keep full names available to assistive technology where the layout clips a title.

**Appearance.** System follows device preferences. Settings → Account stores a light or dark override in the current browser. The profile menu also changes appearance. Dark mode uses warm charcoal, a bronze header band, brighter saffron actions and an ivory foreground. Only the monochrome wordmark changes polarity. Keep images and jackets in their original colors. Use the same roles for both palettes in CSS modules (`var(--color-ink)`) and utilities (`text-ink`).

| Color roles | Use |
| --- | --- |
| `canvas`, `surface` | Page background, inputs and overlays |
| `saffron`, `tint` | Welcome and music identity bands, subtle highlighted areas |
| `ink`, `muted` | Primary text and supporting copy |
| `action`, `action-hover`, `on-action` | Primary action, hover and its foreground. Use action on canvas or surface for active links and focus |
| `track`, `love` | Unfilled score segments and active favorite hearts |
| `line`, `edge` | Decorative separators and interactive control boundaries |
| `danger` | Destructive labels and errors, paired with an explanation |

**Geometry.** Use a 4 px grid, 8 px between related inline items and 12–16 px between controls. Separate sections with whitespace and a single rule. Use the cover radius (2 px) for jackets, the control radius (6 px) for controls and the dialog radius (16 px) for modal surfaces. Keep the decorative vinyl hidden from assistive technology.

| Layout property | Below 768 px | From 768 px |
| --- | --- | --- |
| Content | `ui-frame` with `--gutter` of 16–32 px | Same gutter, centered up to 1120 px |
| Header minimum | 53 px | 69 px |
| Space before the heading | 20 px | 28 px |
| Gap between sections | 24 px | 32 px |

The header grows for text zoom, wrapping and safe areas. `SiteHeader` measures its actual height into `--header-height`. Use that value for sticky elements and scroll offsets. Keep the title and actions in `PageTitle`. Secondary actions wrap before they crowd the title.

## Assembling a screen

The shell supplies the header and skip link. Give each screen a meaningful browser title and one `Main` with a single H1. Use neutral metadata on private pages. A typical page inside a route group looks like this.

```tsx
import { ActionLink, EmptyState, PageTitle } from "../_ui/controls";
import { Main } from "../_ui/page";

export default function Albums() {
    return (
        <Main className="ui-frame">
            <PageTitle actions={<ActionLink href="/discover">Find music</ActionLink>}>
                Your albums
            </PageTitle>
            <EmptyState title="No albums yet">
                Albums you mark as heard appear here.
            </EmptyState>
        </Main>
    );
}
```

[System styles](../apps/web/app/_ui/system.css) supply the frame, title, tabs and basic states. [Navigation](../apps/web/app/_ui/navigation.css), [controls](../apps/web/app/_ui/controls.css) and [music](../apps/web/app/_ui/music.css) use the same dimensions. The root layout loads them once. Dialogs and ratings keep their internal layout in CSS modules.

### Navigation and continuity

- [SiteHeader](../apps/web/app/_ui/site-header.tsx) anchors the wordmark. Members see Home, Discover, Library and Rankings in that order, then global search and account controls. [GuestHeader](../apps/web/app/_ui/guest-header.tsx) keeps the public navigation consistent from Welcome to an individual track.
- Use `nav.ui-tabs` with a descriptive label. Mark a destination with `aria-current="page"` and a toggle with `aria-pressed`. [SectionLink](../apps/web/app/_ui/section-link.tsx) uses a real URL and preserves mounted local sections, including unsaved edits. Use it only when the page itself reads the new search parameters. Give shortcuts the same URL as the section link.
- Use [MusicSearchInput and searchCategories](../apps/web/app/_ui/music-search.tsx) for Discover and quick search. Keep the selected category on the next query. Discover anchors the field below its title and links to releases, community charts, editorial pages and Browse. The quick search explains what Enter opens.
- Use [LinkDropdown](../apps/web/app/_ui/link-dropdown.tsx) for a list of links that opens above the page. It supports Tab, Escape, focus return and dismissal on outside interaction. A native details element is enough for inline content.
- Keep the URL or current history entry responsible for the active filters, display mode and loaded range. Use [rowPosition and restoreRow](../apps/web/app/_ui/list-position.ts) for music links. Restore keyboard focus and the row's position after the data is ready. Respect modified clicks and opening in another tab. Recheck permissions and data revision before restoring a private list.

### Controls and feedback

| Need | Use | Contract |
| --- | --- | --- |
| Run an action | [Button](../apps/web/app/_ui/controls.tsx) | Defaults to `type="button"` and primary tone. Explicitly set `type="submit"` for form submission. Use secondary, quiet and danger for other actions |
| Navigate | `ActionLink` or a text link | Defaults to secondary. Use one primary action per form and name the destination |
| Select | `Switch`, `.ui-options`, `ViewSwitch` | Give the switch an accessible name. Expose checked, pressed or current state as well as a visible shape or underline |
| Enter data | [Field and focusInvalid](../apps/web/app/_ui/field.tsx) | Keep a visible label, stable name, hint or associated error. Focus the first invalid field after submission |
| Sign in or change credentials | [Access and AccountField](../apps/web/app/_ui/access.tsx), [AccountForm](../apps/web/app/_ui/account-form.tsx) | Use appropriate autocomplete values. Guard submission before hydration and use POST. Distinguish sign-in from password creation |
| Copy a URL | [CopyValue](../apps/web/app/_ui/copy-value.tsx) | Show the complete value and select it for manual copying when clipboard access fails |
| No content | `EmptyState` or [PageNotice](../apps/web/app/_ui/page.tsx) | Explain what belongs here or why the destination is unavailable. Offer a useful next action or safe return without exposing private data |
| Request in progress or failed | `aria-busy`, `role="status"`, `RetryNotice` | Preserve geometry and input, disable duplicate submissions, announce results and explain how to recover |

Use [Icon, Glyph and StatusGlyph](../apps/web/app/_ui/icons.tsx) with a text label or an accessible name on the control. Aim for 44 px controls. Inline artist credits have a 28 px minimum, 32 px on coarse pointers. Keep a 2 px focus outline with a 3 px offset. Target at least 4.5:1 contrast for regular text and 3:1 for interactive boundaries. Keep transitions brief (160 ms) and respect reduced motion.

### Dialogs and destructive actions

Use [Modal](../apps/web/app/_ui/dialog.tsx) for a titled overlay with a close button. The lower-level `Dialog` supports custom shells such as search. Supply a label, a close callback and `busy` during writes. Mark the intended first control with `data-initial-focus`. Escape and backdrop clicks request dismissal. Closing restores focus to the opener when possible.

Use `DialogForm` for editors with an action footer. Pass controls through `actions`, the status through `notice` and any error through `error`. The form body scrolls separately from its actions and adapts to the visual viewport. Keep a draft mounted while the user decides whether to discard it.

[useConfirmation](../apps/web/app/_ui/confirmation.tsx) renders a dialog outside hidden sections and initially focuses the safe choice. Render the returned `confirmation` alongside the trigger. Pass `ask` a title, message, cancel label, confirm label and `onConfirm` callback. Explain what will be removed and what will be retained. Perform the write only after confirmation and keep failure handling in the owning route.

### Music and listening

- [CoverArt and Avatar](../apps/web/app/_ui/artwork.tsx) keep jacket and portrait geometry stable while loading or when an image is unavailable. Use initials for listeners and artists. Use `ArtworkImage` for custom zoom views that manage their own image sources. Avoid duplicating accessible titles on a linked cover and its adjacent text.
- [MusicHeader, TrackHeader and ReleaseCredit](../apps/web/app/_ui/music.tsx) keep album and artist pages related to the compact track view. Preserve explicit editions, the track anchor and the distinction between an album link and an edition link.
- Use `RatingButton` to open [RatingEditor](../apps/web/app/_ui/rating.tsx). Keep zero distinct from empty, support decimal commas and allow a deliberate removal. Keep favorite, rating, listening date and ownership independent. A private diary note stays separate from a published review.
- Keep Activity first on Home, with Picks available on phones. Library has a stable More views trigger, a list/grid switch and a direct route from statistics to filtered albums. Keep an album name visible in a filtered diary and a clear way to remove that filter.
- [Rankings](rankings.md) show equal-sized covers with stable controls. Keep the current order alongside the duel on wide screens and below it on mobile. Separate a local display limit from profile publication. Keep the four pinned profile records in order, two across on phones and four on wide screens.
- In Settings, distinguish immediate changes from those requiring Save changes. Keep visitor preview close to visibility controls. In [imports](album-imports.md), show selection, conflicts and replacements before applying. Separate guided connection steps from manual server configuration.

## Verify a change

Run `bun install --frozen-lockfile` at the repository root. Start the local web app and API with the usual development configuration. From `apps/web`, run `bun run test:ui` with Chrome installed. The [Playwright configuration](../apps/web/playwright.config.ts) accepts only a local HTTP origin. Tests use axe alongside explicit keyboard and layout assertions.

| Environment variable | Purpose |
| --- | --- |
| `MELOLIST_UI_URL` | Local web origin, default `http://127.0.0.1:3001` |
| `MELOLIST_UI_BROWSER` | Browser channel, default `chrome` |
| `MELOLIST_UI_EMAIL`, `MELOLIST_UI_PASSWORD` | Local test account. Member checks skip without these. Keep credentials out of the repository |
| `MELOLIST_UI_ALBUM` | Album MBID in the local test catalog. Use a test album outside Listened, Want to listen and Archive with no rating, reviews or diary entries. The More and Manage tests each save and clear a zero rating, remove Listened and leave two rating changes in the test account’s history. |
| `MELOLIST_UI_PROFILE` | Handle with at least 105 visible rated tracks for the Top 500 return test |
| `MELOLIST_UI_PRODUCTION=1` | Run against a local production build and skip the development gallery |

Check 320, 390, 768, 900 and 1440 px, both themes, large text and the widths around the affected breakpoint. Compare guest, member, empty, long-title, missing-artwork and private states. Try Tab, Shift+Tab, Escape, Back, Forward and refresh. Check overlays on a phone with the keyboard open as well as a short desktop window. Automated checks cover only part of accessibility and device behavior.
