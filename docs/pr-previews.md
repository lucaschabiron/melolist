# Railway PR previews

Open the PR web domain and choose **Open demo**, or visit `/login` and choose
**Sign in to demo**. No credentials are needed. Each new session gets a
private library with fictional listens, favorites and reviews. Two fictional
public listeners share activity. Treat the whole environment as public and
use sample data only. Signing out loses access to the library. Sessions last
up to 24 hours and the data stays in the PR database until teardown.

Railway supplies the project and environment IDs, `melolist-pr-<number>`
environment name, and matching `web-melolist-pr-<number>.up.railway.app`
service domain. Use the private API, Postgres and Redis services in that
environment. The demo endpoint rejects other origins and refuses to seed a
database containing non-demo users. Limits are five requests per minute per
client, twelve new users per minute across the PR and 250 total users
including the fictional listeners.

Preview builds use same-origin calls and disable indexing and analytics.
The API signs cookies separately per environment and disables mail,
password login, signup and avatar storage. The worker keeps interactive
catalog requests but skips scheduled imports and R2 caching. These runtime
checks are not a secret-management boundary. Keep production credentials
out of untrusted PR builds and use Railway's deployment approvals.
