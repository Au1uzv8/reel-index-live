# REEL INDEX — Live Search

Static, mobile-first PWA for answering “มีเรื่องนี้ในคลังไหม”.

- Search by Thai title, English title, original title, alias, year, or director
- Displays only basic title-level information: year, IMDb rating, runtime, resolution, categories, and copy count
- Does **not** expose drive letters, folder names, filenames, or local file paths
- Works offline after first load and can be installed to a phone home screen

The sanitized catalog in `data/catalog.json` is generated from the local REEL INDEX database.
Film metadata is sourced from IMDb Non-Commercial Datasets, Wikidata, and English Wikipedia.
This site uses no backend, cookies, analytics, or external assets.
