# Home recommendations

`GET /users/me/discover` ranks up to 12 albums for the signed-in member.
The Popular tab and the public Discover pages have separate queries.
Apply migration `0038_recommendation_feedback` before starting the updated API.

## Selection

- Pins, favorite albums and artists, ratings and repeated diary entries contribute to the taste profile. Records marked as heard, wanted, owned, archived, rated, pinned or favorited, and records in the diary are excluded. Saving something for later makes its artist familiar without implying approval.
- The ranker combines artist and album genre preferences, audience, recent releases, artwork and a small daily rotation. The local snapshot can fill gaps when the curated catalog is thin.
- For collaborative filtering, use at most 40 public, verified listeners with usernames. They must have at least three shared, heard, unarchived ratings, a mean absolute difference below 2/10 and at least one shared rating of 7/10 or higher from both listeners. Albums rated at least 8/10 by these listeners get a bounded boost. The response exposes no neighbor identities or scores. Access is reevaluated on every request.
- Each group of four reserves at least two slots for distinct unfamiliar artists when available. Use album IDs for deduplication and artist IDs for variety. Exhaust distinct artists before offering another album by the same artist.

## Feedback and learning

`PUT /users/me/discover/:mbid` uses the session owner and resolves the album to its internal ID. There is one private row per member and album. Account or album deletion cascades to feedback.

- Opening an album or adding it to Want to listen from For you records the suggestion source. Merely rendering a card writes nothing. A click, an unrated play or a queue entry alone contributes no positive reward.
- For an album heard after the interaction, a favorite or a rating of at least 7/10 gives +1. A rating under 5/10 gives −1. Archiving removes this signal. The API reads current library state, so corrections affect the next request.
- Not interested hides the album persistently in For you and contributes −0.5. Undo restores eligibility and any prior attribution. Neither action updates the library or activity feed.
- The model adjusts each source separately. It divides weighted rewards by three plus the sum of weights. The 30-day half-life and 90-day window limit the influence of older choices. Explicit hides remain effective beyond the window. Expired, unhidden records are pruned on the next open or hide.

The weights are initial heuristics. Evaluate musical relevance on real listening outcomes separately from tests of ranking behavior.
