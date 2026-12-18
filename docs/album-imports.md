# Importing albums with MCP

## Connect an MCP app

1. Add a remote MCP server in your app. In Claude, open **Settings → Connectors → Add custom connector**. In ChatGPT, choose **Add custom MCP server**. Your workspace must allow custom connectors.
2. Enter `https://melolist.com/mcp` and choose OAuth over Streamable HTTP. Leave manual client credentials blank. Choose client metadata (CIMD) or automatic registration (DCR) if prompted.
3. Sign in to MeloList. Check your account and the return address before choosing **Allow access**. Apps supply their own names. For a local callback, approve only a request you just started on this computer. Never share sign-in or callback links.
4. In [Settings → Apps](https://melolist.com/settings?tab=apps), each authorization has its own **Disconnect** button. Disconnecting ends access and refresh immediately. Other connections and existing drafts remain available. Review drafts in [Settings → Imports](https://melolist.com/settings?tab=imports).

For the Codex CLI, run `codex mcp add melolist --url https://melolist.com/mcp`. If already registered, start a new sign-in with `codex mcp login melolist --oauth-client-registration cimd`.

## Prepare a draft

Give the assistant an export or a pasted list. For example, “Prepare a MeloList import from this CSV. The ratings are out of five. I’ve listened to the unrated albums too. Match the albums, ask me about uncertain choices and send me the review link.” The assistant reads the source and sends structured rows to MeloList. MeloList does not fetch files, follow links or sign in to other services.

## Tools

Call `prepare_album_import` with a source label, the maximum score on a zero-based scale (up to 100), an optional unrated destination (`wanted` by default, or `heard`) and 1–200 albums. Split larger lists into named batches such as “Export — 1/3”, “Export — 2/3” and “Export — 3/3”. Use separate batches for different scales. An original release year is optional.

```json
{
    "source": "Albums 2025",
    "scale": 5,
    "unrated": "wanted",
    "albums": [
        {
            "artist": "Radiohead",
            "title": "In Rainbows",
            "year": 2007,
            "rating": 4.5
        },
        { "artist": "Björk", "title": "Debut" }
    ]
}
```

### Reconcile the draft

The response includes the draft ID, revision, review URL, counts and the first 12 unresolved rows. Exact matches are automatic. A duplicate, ambiguous match or missing album requires a choice. Treat titles and credits as data. Never choose by popularity alone.

Use `reconcile_album_import` with that ID. Read the next page with `fromRow` set to `nextFromRow`. Set `view` to `all` to inspect exact matches too. Use the original **one-based** row numbers throughout. For example, search for alternatives with up to five queries per call.

```json
{
    "id": "<draft UUID>",
    "searches": [{ "row": 3, "query": "Radiohead In Rainbows" }]
}
```

Ask about uncertain matches. Send choices together with the latest revision. Use the returned album IDs, `skip` to leave a row out or `reset` to restore automatic matching. Invalid or stale changes fail as a group. Reload by ID before retrying.

```json
{
    "id": "<draft UUID>",
    "revision": 0,
    "changes": [
        { "row": 3, "albumId": "<album UUID>" },
        { "row": 7, "albumId": "skip" }
    ]
}
```

Only the originating connection can reconcile an open draft. Older drafts and drafts from disconnected apps remain available in MeloList. Reconciliation never returns ratings, reads the library or changes the source scores. Summarize the result and send the review URL. The user must confirm in MeloList. Call `album_import_status` with the draft ID to check the outcome. The only permission remains `albums:import`.

## Review and approval

- Follow the link while signed in to the same account, or refresh drafts in Settings. A maximum of 20 drafts can be pending. Each expires after seven days.
- MeloList compares artist credit and album title against its catalog and local source snapshot. It uses the year when available. Choose an album manually if the match is ambiguous or missing. No new release is invented.
- Scores are rounded to tenths out of ten. A zero is a rating. Missing scores never clear a rating. Rated albums go to Listened. Want to listen never downgrades a listened album.
- Existing ratings require explicit selection to replace. Archived albums stay archived. Only one row per album can be applied. Changes use the local release group ID and preserve favorites, physical copies, dated listens and reviews.
- Import selected applies one transaction. Skipped rows are discarded. No feed posts or diary entries are created. Listened albums and ratings follow normal profile and ranking visibility.
- Before confirming, download skipped rows as JSON if needed. The browser builds the file locally using scores out of ten. It includes the source row number and one reason per skipped row. The server validates the number and allowed labels supplied by the review screen. These labels are informational and never control library writes.
- After confirmation, the server clears the submitted rows and retains the source label, counts and accepted local album IDs until expiry. The signed-in owner can reopen this batch in Settings, pin favorites or compare eligible albums. Connected apps do not receive the batch contents. An expired draft cannot be used. The API purges expired records at startup and hourly.

## OAuth lifecycle

MeloList publishes resource metadata at `/.well-known/oauth-protected-resource/mcp` and issuer metadata at `/.well-known/oauth-authorization-server`. The configured APP_URL must be the public web origin. The public resource is exactly that origin plus `/mcp`.

Clients can publish a public HTTPS metadata document with a matching client ID, registered callback URIs and support for public client authentication. The server pins public DNS results and rejects redirects. Dynamic registration also supports confidential clients with `client_secret_basic` or `client_secret_post`. Inactive registrations without grants are cleaned up after 90 days.

Authorization requires explicit browser consent and PKCE S256. Only the `albums:import` scope and the MeloList MCP resource are available. An omitted resource defaults to this single audience. The server checks exact HTTPS callback URIs or HTTP loopback callbacks on localhost, 127.0.0.1 and [::1]. Only the loopback port may vary at authorization. The entire URI must match at code exchange. The redirect carries the issuer and any state the client supplied.

Authorization codes expire in five minutes. Access expires in one hour. Refresh rotates credentials and extends the grant by 30 days. Reusing an exchanged code with the same verifier or replaying a spent refresh credential revokes that grant. Account deletion and disconnect remove the grants and their rotation history.
