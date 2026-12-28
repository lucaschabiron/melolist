# Personal rankings

The main navigation opens `/rankings` for albums or `/rankings?kind=tracks` for tracks. Reviews remain on profiles and at `/reviews`.

## Eligibility

- Albums include every listened, unarchived library release with an active local group. A rating is optional.
- Tracks use local recording IDs. The earliest official edition with tracks takes priority, with other available editions as fallback. Explicitly rated recordings from other editions of the same listened release also qualify. Repeated appearances of the same recording occupy one place. A live performance with its own recording ID keeps its own place.
- An album with no local tracklist counts as pending. Open it from the library to trigger the usual catalog lookup, then reload the ranking. Opening Rankings never imports an entire library.
- Removing a release from eligibility excludes it and its comparisons from scoring. Restoring it with the same local ID restores those choices.

## Order and controls

The interactive page and shared lists use the same deterministic engine in `apps/api/src/modules/rankings/engine.ts`. Stored ratings in tenths give each entry a starting score of `0.045 × (rating − 60)`, with missing ratings starting at zero. Explicit zero ratings remain distinct. Equal scores use the local ID as a stable tiebreaker.

The engine fits a regularized Bradley–Terry model over all eligible comparisons. A win contributes one win, a tie half a win per side. Skips advance the round without affecting scores. The display limit only changes the list. Switching from Top 100 to another view keeps the same duel.

### Choosing a duel

1. Give recently shown entries a break of up to five prompts where possible. Exclude the last twelve pairs in either order, shortening that window on small boards to keep at least one pair available.
2. Pick the first entry from those with the fewest comparisons until each has three wins, losses or ties in total. After that, all available entries participate. At either stage, weight the draw by `(1 + 8 / (1 + (rank − 1) / 20)²) / (1 + comparisons)`. At equal exposure, #1 carries three times the weight of #21. The weight decreases smoothly, so the rest of the board stays in rotation.
3. Choose an opponent by proximity in score and rank, favoring entries below three comparisons and penalizing previous meetings. Skipped pairs count as previous meetings and leave comparison totals unchanged.

The draw uses the number of previous prompts, including skips, so a reload or Undo reproduces the pair and its left/right order. Both album and track boards use the same selector. Selection leaves the scoring model and saved choices unchanged.

Rounds last up to ten prompts, capped by the number of unique pairs. Left and right arrow keys choose a side. Z or Undo removes the most recent duel or manual placement action. Manual positions reserve a slot and exclude the entry from duels until released. The newest placement takes precedence on collisions. Search includes entries outside the displayed top. Changing the display limit never changes publication settings.

Library offers a first comparison when two albums can be compared and the listener has no saved album win or tie. The quick comparison uses the same revision and Undo rules as the full board. It prefers two ratings within half a point and falls back to the regular selector when no such pair exists.

A completed round highlights an entry into the top ten, a new leader or the largest rise. If no positions changed, it names the current leader. Changes compare the order with and without this round’s comparisons and keep manual placements.

## Optional Apple Music previews

**Preview** opens a single inline player below the two covers and voting controls in Rankings and quick comparisons. Switch sides without closing it. The selected button stays highlighted. Voting, skipping or changing the pair removes the player. Arrow keys and Z on the preview controls do not change the ranking.

Public and member album pages share a bottom player for the album and its tracks. The page reserves its measured height so the last track and footer stay reachable. Changing editions closes the player. On either screen, selecting a different item replaces the player and cancels any pending lookup. Select the same preview again, use **Close preview**, or press Escape on a preview control to dismiss it.

The catalogue lookup uses the release group or recording ID. A missing or ambiguous match offers a search. A match offers a direct Apple Music link and a choice to load the [official player](https://artists.apple.com/support/1117-apple-music-marketing-tools). Apple controls playback, availability and edition. There is no playback requirement, vote, rating or diary entry.

The first matched preview asks before loading Apple’s player. **Allow and load** and **Block** apply across duels and album pages for six calendar months in this browser. Opening another preview does not extend the period. Closing without choosing leaves the question open. A blocked preview keeps the external link available.

Change the choice under **Settings → Privacy → Apple Music previews** or on the public **Privacy Policy** page. **Ask next time** clears the choice. **Turn off previews** in a loaded player blocks previews and removes the frame, including in other open tabs. The versioned local storage entry contains only the decision and timestamp. If storage is unavailable, the page displays a warning and keeps the decision in memory until reload.

The player runs on Apple's origin only after consent. See [Apple's web player privacy notice](https://www.apple.com/legal/privacy/data/en/apple-music-web/) and [link and credit guidance](https://marketing.services.apple/apple-music-identity-guidelines). Keep the [iTunes Search API](https://performance-partners.apple.com/search-api) limited to catalogue matching. MeloList never extracts, proxies or caches audio. Apple documents embedding on websites and does not specifically address ranking duels. Reassess the terms before changing the player or tying playback to voting.

## Persistence and visibility

Migration 0019 adds a board and an event log per user and kind. Authenticated reads and writes go through `/users/me/rankings/:kind`. A write includes the board revision and a command. A row lock serializes changes. Stale revisions or ineligible entries return 409 and require a reload. No command updates library ratings.

Both boards start private. Each can publish a live top 10, 50, 100 or 500 on the profile. The authenticated endpoint `/users/:handle/rankings` applies profile visibility and follow approval before returning shared entries. It excludes ratings, votes, manual flags and model scores. Member links preserve the Rankings tab and the selected board through sign-in and email verification. Switching back to Only me revokes access through profile links.

Run `bun test apps/api/src/modules/rankings`. The database test requires a migrated, disposable localhost database with matching TEST_DATABASE_URL and DATABASE_URL.
