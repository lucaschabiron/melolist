# Public catalogue and search indexing

Anonymous visitors can use /discover, /charts, /new-releases, /community and /guides. Music detail URLs use a readable label and a stable identifier so two works with the same title remain distinct. The member URLs are also valid entry points. Anonymous readers get public HTML at those addresses, with a canonical link to the public URL.

Public reads use the read-only /catalog/public routes. They never need session cookies or a live provider import. Member pages and actions still require authentication. After each chart filter, at least ten albums must each have five distinct public raters. Only those albums rank, by the displayed one-decimal average with shared places for ties. Smaller samples show unranked Listener picks, ordered by recent library activity. Year and decade use the first release date. Genres come from the artist profile. New releases cover dated albums in the local catalogue.

Only verified, named, public accounts can appear. A list is private by default. Publishing also publishes future additions while the profile stays public. Switching to private removes reviews, lists and the profile from public responses and sitemaps. Search engines may retain copies until they recrawl.

## Registering the production site

1. In Google Search Console add the URL prefix `https://melolist.com/`. For HTML verification set `GOOGLE_SITE_VERIFICATION` on Railway's web service to the content value of the verification tag.
2. In Bing Webmaster Tools import the verified Google property or set `BING_SITE_VERIFICATION` to the content value of the msvalidate.01 tag for a manual setup.
3. Deploy updated variables, confirm the tags in the homepage HTML and finish verification in each console. Keep the tags installed. DNS-verified properties can skip the HTML steps.
4. Submit `https://melolist.com/sitemap.xml` in each console. Inspect a canonical album, an artist and a chart. The index links to XML files with at most 2,000 entries per catalogue segment. Search queries and raw album stubs are excluded from indexing.
5. Check indexing reports for failed fetches, duplicate canonicals and excluded URLs. Compare organic impressions and clicks on public routes over time.

## Catalogue directories

Discover links to `/discover/artists`, `/discover/albums` and `/discover/tracks`. Each directory uses the public sitemap selection and lists up to 60 entries per page, sorted by lowercased display name and stable catalogue ID. The first page uses the base path. Later pages use a number such as `/discover/albums/2`. Every page has its own canonical URL and ItemList, and appears in `/sitemaps/pages.xml`. These paths are separate from search results, which remain excluded from indexing.

To audit discovery, follow the server-rendered links from Discover through each directory. Compare the unique detail URLs against all matching sitemap segments. Check that the ItemList entries match the visible links, page 1 redirects to the base path, and out-of-range pages return 404. Use Search Console to measure actual indexing and impressions separately.
