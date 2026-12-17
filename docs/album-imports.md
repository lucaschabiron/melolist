# Importing albums with MCP

## Connect ChatGPT

1. On the ChatGPT website, open Plugins, choose **+ → Add custom MCP server** and name it MeloList. Your workspace must allow custom MCP servers.
2. Enter `https://melolist.com/mcp`, select **OAuth**, and use Client ID Metadata Documents (CIMD) if prompted. Dynamic client registration is also supported for ChatGPT. Leave manual client credentials blank.
3. Create the plugin, sign in to MeloList, verify your account on the consent screen and choose **Allow access**.
4. To end access for this account, select **Disconnect ChatGPT** in [Settings → Imports](https://melolist.com/settings?tab=imports). This disconnects every ChatGPT connection for the account and keeps the drafts.

## Connect Codex

In Codex, add a Streamable HTTP MCP server with URL `https://melolist.com/mcp`. Select OAuth with CIMD. For the CLI, run `codex mcp add melolist --url https://melolist.com/mcp` once. If the server is already registered, start a new sign-in with `codex mcp login melolist --oauth-client-registration cimd`.

Only approve a connection you started in Codex on the same computer. A local callback returns control to Codex. If the window has closed or the request has expired, restart sign-in from Codex. Never share the sign-in or callback URL.

**Disconnect Codex** in [Settings → Imports](https://melolist.com/settings?tab=imports) closes Codex connections without affecting ChatGPT or drafts.

## Prepare a draft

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

The response includes an ID and a review URL. Call `album_import_status` with `{"id":"<draft UUID>"}` to check the outcome. The only permission is `albums:import`. The plugin cannot read a library, view individual drafts or apply changes.

## Review and approval

- Follow the link while signed in to the same account, or refresh drafts in Settings. A maximum of 20 drafts can be pending. Each expires after seven days.
- MeloList compares artist credit and album title against its catalog and local source snapshot. It uses the year when available. Choose an album manually if the match is ambiguous or missing. No new release is invented.
- Scores are rounded to tenths out of ten. A zero is a rating. Missing scores never clear a rating. Rated albums go to Listened. Want to listen never downgrades a listened album.
- Existing ratings require explicit selection to replace. Archived albums stay archived. Only one row per album can be applied. Changes use the local release group ID and preserve favorites, physical copies, dated listens and reviews.
- Import selected applies one transaction. Skipped rows are discarded. No feed posts or diary entries are created. Listened albums and ratings follow normal profile and ranking visibility.
- After confirmation, the server clears the submitted rows and retains the source label and counts until expiry. An expired draft cannot be used. The API purges expired records at startup and hourly.

## OAuth lifecycle

MeloList publishes resource metadata at `/.well-known/oauth-protected-resource/mcp` and issuer metadata at `/.well-known/oauth-authorization-server`. The configured APP_URL must be the public web origin. The public resource is exactly that origin plus `/mcp`. ChatGPT uses the HTTPS callbacks documented by [OpenAI](https://developers.openai.com/apps-sdk/build/auth/). The [Codex native client](https://chatgpt.com/oauth/codex/client.json) can return to the registered HTTP loopback hosts at `/callback` with a dynamic port per RFC 8252. The exact URI, including the port, must match at code exchange. Authorization requires explicit browser consent, a state value, PKCE S256 and resource binding. Each redirect carries the issuer identifier.

Authorization codes expire in five minutes. Access expires in one hour. Refresh rotates credentials and extends the grant by 30 days. Reusing an exchanged code with the same verifier or replaying a spent refresh credential revokes that grant. Account deletion and disconnect remove the grants and their rotation history.
