# Importing albums with MCP

Open [Settings → Imports](https://melolist.com/settings?tab=imports) and create an import token. Save it directly in the MCP client's secret settings. The token is shown once and expires in 30 days. Revoking or replacing it disables the old token immediately. Revocation leaves existing drafts available for review.

Use a Streamable HTTP client with bearer authentication. The server URL is `https://melolist.com/mcp`. A client requiring OAuth without support for custom headers cannot use this endpoint yet. With Codex, store the token in the environment variable `MELOLIST_IMPORT_TOKEN` available to the client and register the server with the following command.

```sh
codex mcp add melolist --url https://melolist.com/mcp --bearer-token-env-var MELOLIST_IMPORT_TOKEN
```

Give the assistant an export or a pasted list. For example, “Prepare a MeloList import from this CSV. The ratings are out of five. I’ve listened to the unrated albums too. Send me the review link.” The assistant reads the source and sends structured rows to MeloList. MeloList does not fetch files, follow links or sign in to other services.

## Tools

Call `prepare_album_import` with a source label, the maximum score on a zero-based scale (up to 100), an optional unrated destination (`wanted` by default, or `heard`) and 1–200 albums. Split larger lists into named batches. Use separate batches for different scales. An original release year is optional.

```json
{
  "source": "Albums 2025",
  "scale": 5,
  "unrated": "wanted",
  "albums": [
    { "artist": "Radiohead", "title": "In Rainbows", "year": 2007, "rating": 4.5 },
    { "artist": "Björk", "title": "Debut" }
  ]
}
```

The response includes an ID and a review URL. Call `album_import_status` with `{"id":"<draft UUID>"}` to check the outcome. The token grants no library read access or permission to apply changes. Keep tokens out of prompts and import data.

## Review and approval

- Follow the link while signed in to the same account, or refresh drafts in Settings. A maximum of 20 drafts can be pending. Each expires after seven days.
- MeloList compares artist credit and album title against its catalog and local source snapshot. It uses the year when available. Choose an album manually if the match is ambiguous or missing. No new release is invented.
- Scores are rounded to tenths out of ten. A zero is a rating. Missing scores never clear a rating. Rated albums go to Listened. Want to listen never downgrades a listened album.
- Existing ratings require explicit selection to replace. Archived albums stay archived. Only one row per album can be applied. Changes use the local release group ID and preserve favorites, physical copies, dated listens and reviews.
- Import selected applies one transaction. Skipped rows are discarded. No feed posts or diary entries are created. Listened albums and ratings follow normal profile and ranking visibility.
- After confirmation, the server clears the submitted rows and retains the source label and counts until expiry. An expired draft cannot be used. The API purges expired records at startup and hourly.
