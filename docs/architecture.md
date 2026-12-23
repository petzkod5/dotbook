# DotBook Studio architecture

## Starting point

The original Streamlit app at a8f1c0f passed its three tests on macOS and Linux. It already handled EXIF, transparency, shared median-cut colors, fit/fill, vector circles and solutions. Its image distance was Euclidean RGB, its print geometry was hard-coded, and checking the PDF signature did not test the layout. The new implementation keeps those useful operations in Python and replaces the UI and the data flow.

## Product and print research

- [Mosaci Studio](https://mosacistudio.com/faq) combines batch conversion, several shapes and a numbered key. Its [examples](https://mosacistudio.com/) separate the source, puzzle and reveal. Switching between those views should never reassign a marker.
- [Pixel Mosaic Studio](https://pixelmosaicstudio.art/) uses 24 colors, lettered dots, comparison and single-sided frameable sheets. DotBook uses uniformly sized, two-digit numbers, even on white cells. No edge tracing, variable dot sizes, photo titles or background shading on mystery pages. At a distance the strokes should look even. Repetition can still betray shapes, so inspect the actual puzzle.
- [PublishKAT](https://publishkat.com/generation/mystery-color-by-number) describes sampling regional averages, nearest physical pencil colors, density controls, offset grids and solution pages. We sample the processed image at the actual grid centers. Look for a tight subject crop, distinct values and clear silhouettes. Check eyes and small features in the reveal before printing. These are observations from public product material, not claims about private algorithms.
- [Kuretake dot markers](https://www.zig-cleancolor.com/cleancolordot) have a flexible tip. Test actual diameter and ink spread on the intended stock. Enter swatches from real pens under consistent lighting. A display color is an approximation. Never present invented brand palettes as measured ink.
- [DocuCopies file setup](https://www.docucopies.com/online-printing-resources/setting-up-files-for-print/) specifies 0.25 inch white margins for no bleed. Their [Wire-O guidance](https://www.docucopies.com/order/WIRE-O-BOUND-CATALOGS/) recommends at least 0.5 inch at the punch edge and mirrored duplex margins.
- [Mixam file setup](https://mixam.com/support/filesetup) and [bleed table](https://mixam.com/support/bleed) list 0.6 inch inside, 0.25 inch outside and 0.125 inch bleed for coil and Wire-O. Use their job template and verify page order, profile and cover handling. White interiors can use the no-bleed workflow where accepted. RGB output is not a certified press profile or PDF/X.

Default to portrait US Letter, left Wire-O, 0.75 inch binding clearance, 0.375 inch other margins, single-sided. Request heavyweight, smooth, uncoated stock. Print at 100%, measure a dot, test bleed-through with a backing sheet and order a bound proof.

## Boundaries and decisions

One deployable process serves a Vite build and same-origin FastAPI routes. No third-party photo, font or telemetry requests. React and strict TypeScript own editing, history and canvas interaction. Tailwind and local CSS style native controls and accessible Radix primitives directly. A generated component registry adds little for this small set of editor controls. The canvas consumes the Python cell indices and geometry. It never re-quantizes colors.

Vite builds separate entry pages for `/` and `/studio/`. The home page loads no Studio code and makes no API requests. In `frontend/src/home/`, `Home.tsx` supplies the HTML, `copy.ts` holds the text, `story.ts` computes scroll timing and geometry with pure functions, and `stage.ts` draws the dots on a canvas. The converter generates the four mosaics in `art.json` with one shared marker table.

The story follows the browser’s scroll position without intercepting scrolling. CSS arranges each chapter for phones, tablets and desktops. The canvas measures that layout to place the dots. With reduced motion, each chapter shows its finished state.

Pydantic validates the versioned book manifest. Each page references a source by opaque ID. Project-wide print and palette settings are separate from per-page edits. Books, original photos, working copies, and thumbnails live client-side in browser IndexedDB (`frontend/src/idb.ts`, `frontend/src/storage.ts`), and `.dotbook` archives are packed and unpacked in the browser (`frontend/src/archive.ts`). The FastAPI API (`/api/decode`, `/api/preview`, `/api/preflight`, `/api/export/{kind}`) is stateless: uploads are read into request-scoped memory and discarded after the response. The only server-side database is `telemetry.sqlite3` (`dotbook/telemetry.py`), which records anonymous event name, HTTP status, duration, and page count with no PII, photos, or book content.

On import, including archive restore, the browser checks intrinsic image dimensions one photo at a time. For browser-readable still photos over 50 megapixels it sends a proportional copy with a 1,400-pixel long edge, matching the server working size. For photo covers, the browser sizes a separate copy from the original to the selected trim’s long edge at 300 ppi. If the encoded copy exceeds 25 MiB, it retries as JPEG against the white page background. IndexedDB and archives retain the original bytes. Files the browser cannot read still go through server validation, including the 50-megapixel limit.

The CPU pipeline uses Pillow and pillow-heif for decoding, NumPy and scikit-image for perceptual color work and OpenCV for local photo enhancement. Decode once on import. Sample bounded working images, share one palette across the entire book and reuse one layout in preview and ReportLab export. Independently inspect PDF coordinates and rendered samples in tests. The PDF renderer embeds subsets of [DejaVu Sans regular and bold](https://github.com/matplotlib/matplotlib/tree/v3.10.8/lib/matplotlib/mpl-data/fonts/ttf) under the [bundled license](../dotbook/fonts/LICENSE_DEJAVU). Latin, Greek, Cyrillic and common symbols are supported. Unsupported glyphs and right-to-left text are rejected to avoid missing or misordered print. Numbers are padded to two digits, and markers 100 to 128 print three digits. The printer checks and synthetic kit are described in [print preparation](printing.md). Covers and solutions use vector mosaic artwork.

For plain backgrounds, connected corner filling avoids removing similar colors inside objects. For busy images, a crop-relative box seeds local OpenCV GrabCut. The [quality evaluation](quality.md) records face detection limitations and compares the printed grids and reveals.

## Preview and export performance

The preview endpoint accepts `processed=false` to skip PNG compression and base64 encoding. The response keeps the grid, indices, markers and any subject selection image, with `processed` set to `null`. The editor requests the PNG when Adjusted is active and can reuse it for that page and saved revision. Omitting the parameter keeps the original full response for existing clients.

The browser sends 64 × 64 thumbnails from IndexedDB when an automatic palette is needed. The automatic palette cache holds up to four immutable results keyed by the requested marker count and ordered 64 × 64 RGB samples. Repeated pages contribute repeated samples. Any edit that changes those bytes triggers a fresh calculation, even when it affects a different page. Fixed palettes bypass this cache.

Each PDF export keeps one grid and array of marker indices per rendered page. Puzzles, keys and mosaic covers share them. PDF forms reuse vector geometry and embedded text at the original cell centers. The streams use binary compression. The smaller files can take more time to rasterize in some viewers. Use the [benchmark](../README.md#development) to measure generation separately from display.

The trust boundary is the local instance. The server can read every project. Bind to loopback or require authenticated TLS at a reverse proxy. Never put the raw app on the public Internet. Backups and portable projects contain private originals including possible location metadata.
