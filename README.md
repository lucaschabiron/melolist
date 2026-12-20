<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/logo-lockup.svg">
    <img alt="MeloList" width="196" src="apps/web/public/logo-wordmark.svg">
  </picture>
</h1>

[melolist.com](https://melolist.com) · [Discover music](https://melolist.com/discover) · [Charts](https://melolist.com/charts)

A listening diary for the albums you keep coming back to.

Log a listen, rate individual tracks, and write down what stood out. Build a personal ranking by picking a favorite between two albums or songs at a time.

## Inside the repo

- [Web](apps/web) — Next.js and Tailwind CSS
- [API](apps/api) — Elysia on Bun, with PostgreSQL and Drizzle
- [Importer](apps/importer) and [worker](apps/worker) — catalog imports and background jobs

[Rankings](docs/rankings.md) · [MCP imports](docs/album-imports.md) · [Catalog](docs/catalog-import.md) · [Design system](docs/design-system.md)
