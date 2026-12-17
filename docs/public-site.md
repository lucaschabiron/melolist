# Public catalogue and search indexing

Anonymous visitors can use /discover, /charts, /new-releases, /community and /guides. Music detail URLs use a readable label and a stable identifier so two works with the same title remain distinct. The member URLs are also valid entry points. Anonymous readers get public HTML at those addresses, with a canonical link to the public URL.

Public reads use the read-only /catalog/public routes. They never need session cookies or a live provider import. Member pages and actions still require authentication. Charts use an album's public listener ratings with five votes at the global mean as a prior. Year and decade use the first release date. Genres come from the artist profile. New releases cover dated albums in the local catalogue.

Only verified, named, public accounts can appear. A list is private by default. Publishing also publishes future additions while the profile stays public. Switching to private removes reviews, lists and the profile from public responses and sitemaps. Search engines may retain copies until they recrawl.

## Registering the production site

1. In Google Search Console add the URL prefix `https://melolist.com/`. For HTML verification set `GOOGLE_SITE_VERIFICATION` on Railway's web service to the content value of the verification tag.
2. In Bing Webmaster Tools import the verified Google property or set `BING_SITE_VERIFICATION` to the content value of the msvalidate.01 tag for a manual setup.
3. Deploy updated variables, confirm the tags in the homepage HTML and finish verification in each console. Keep the tags installed. DNS-verified properties can skip the HTML steps.
4. Submit `https://melolist.com/sitemap.xml` in each console. Inspect a canonical album, an artist and a chart. The index links to XML files with at most 2,000 entries per catalogue segment. Search queries and raw album stubs are excluded from indexing.
5. Check indexing reports for failed fetches, duplicate canonicals and excluded URLs. Compare organic impressions and clicks on public routes over time.
