# French station artwork

This catalogue covers the 2,440 French stream entries accepted by the
server's playback filters in the [Radio Browser](https://api.radio-browser.info/)
snapshot used for this release, plus the six built-in favourites.
Multiple streams may belong to one station. Artwork comes from the
directory, broadcaster sites, site icons and [Radio en Ligne](https://www.radio-en-ligne.fr/).
Source hosts are recorded per entry. Station marks belong to their owners.

The snapshot has 1,752 station images, 293 network matches, 206 website
icons and 189 generated monograms. These are automated matches. Check
the station name and broadcaster when correcting a match. The key
`*` provides the generic image for new directory entries.

## Updating artwork

Each tab-separated row in `index.tsv` gives the station UUID or preset
key, SHA-256 digest of the PNG, byte offset in `images.pack`, byte count,
match type and source host. The pack concatenates unique PNG files.
Keep the two files together. The server never fetches an image URL
supplied by a terminal or directory search.

Re-encode replacement images as PNG at most 192 pixels on either side
and 65,536 bytes. Rebuild offsets in bytes, reuse matching digests and
update the source and match type. Run `node --test tests/server/LLT/radio.test.js`
to verify the pack. A changed digest gives the replacement a new URL.
