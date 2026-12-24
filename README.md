# REEL INDEX — Live Search

Static PWA that uses the same REEL INDEX design as the local app, for answering “มีเรื่องนี้ในคลังไหม” on any phone.

- Search, filters, sorting, spotlight, detail view, comparison tray, and dark cinema styling match the local app
- Shows basic metadata, HDD alias, relative folder, filename, and copy count; absolute drive paths and content hashes are not published
- Works offline after first load and can be installed to a phone home screen
- App icons and the header profile image use the same `profile.png` as 9AU-PORTFOLIO

The sanitized catalog in `data/catalog.json` is generated from the local REEL INDEX database.
Film metadata is sourced from IMDb Non-Commercial Datasets, Wikidata, and English Wikipedia.
This site uses no backend, cookies, analytics, or external assets.
