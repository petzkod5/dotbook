# DotBook Studio

Turn photos into mystery dot coloring books on your own computer. The editor and FastAPI service run together. A book keeps one numbered palette across every page, with separate vector PDFs for the interior and covers.

## Run locally

With Docker Compose installed, run the following in the repository root.

```sh
docker compose up --build -d
docker compose ps
```

Open [DotBook Studio](http://127.0.0.1:8000). First launch opens **Wild Escapes**, an editable book of original illustrations. Choose **New book** for a blank project. The named volume survives `docker compose down`. Avoid `down -v` unless you intend to erase it.

The app has no accounts. Anyone who can reach it can read and change every project. Keep it on loopback or protect the entire origin with an authenticated proxy. See [deployment and backups](docs/deployment.md).

## Kubernetes

The [Helm chart](deploy/dotbook/README.md) supports a private service, authenticated Traefik, Ingress and Gateway API. Start with the [deployment profiles](deploy/examples), supply your own Studio image, and review the controller and storage settings. Scheduled verified SQLite snapshots use a separate volume. The GitHub Actions Helm job packages the chart and validates it on Helm 3 and 4.

## Make a book

1. Choose the folder menu beside the title to rename or switch books. Drop photos on the editor or select **Add photos**. JPEG, PNG, WebP and HEIC still images are supported. The limits are 25 MiB and 50 megapixels per photo, 100 pages and 500 MiB of originals per book.
2. Choose **Photo** and **Adjusted** to frame the subject. Use crop zoom and position to feature faces. Use **Replace background** for a plain backdrop or **Select subject** and draw a box around the part to keep. Compare the crop and mosaic before printing.
3. Choose **Mosaic** for shape and density. For a real marker, turn on **Set dimensions in mm** and set diameter and gap. Dot spacing is measured between the paths, so the printed outline takes some of the gap. Use the wheel or zoom buttons and drag to pan. Double-click to reset.
4. Choose **Edit palette** to enter or sample physical swatches. Automatic colors can change with the pictures and edits. Choose **Apply fixed palette** to lock assignments before you print or order pens. The two-digit puzzle number is the marker's position in the list. Codes and names appear on an automatic reference sheet. Swatches are approximations. The app contains no manufacturer color claims.
5. Drag thumbnails to reorder, or use page menus to move, copy, rename or delete. Edits save automatically. **Apply edits to all pages** copies the current crop and conversion settings to all pages and new uploads. Finish saving before switching devices. A conflicting edit from another tab is rejected.
6. Choose **Print** for trim, binding, dedication, instructions, marker sheet, answer layout and cover artwork. **Export PDF** offers separate files or one combined book in duplex reading order. The folder menu saves and imports a complete `.dotbook` archive. It contains private original photos, including any embedded metadata.

## Marker files

Import a JSON array of objects with `code`, `name` and `hex`, or CSV with that header. You can also paste comma-separated six-digit hex colors. Codes must be unique. For example, this is a synthetic two-marker set.

```csv
code,name,hex
01,Paper,#FFFFFF
02,Ink,#14293B
```

To calibrate, photograph the marker chart evenly lit on the intended stock. Use **Edit palette → Calibrate**, select a code and click inside its ink patch. Check the RGB values and repeat for each pen. Save the palette separately to reuse it.

## Print a proof

Download the six-page synthetic kit under **Export PDF**. See [print preparation](docs/printing.md) for measurement instructions and DocuCopies and Mixam file setup.

Start with portrait US Letter, a 0.75 inch left Wire-O margin, 0.375 inch outside margins and single-sided coloring pages. Choose heavyweight smooth uncoated paper. Print at actual size and test ink spread and bleed-through with a backing sheet. For double-sided equipment choose mirrored margins or explicit blank backs. The latter doubles every interior sheet, including the key.

Numbers shrink to fit. Interior export rejects labels under 4 pt. Reduce density or increase diameter, especially on A5. Prefer larger dots for accessibility. Vector artwork stays inside the safe area. Bleed adds white space outside the TrimBox. The separate cover PDF contains front and back in reading order. Optional photo covers use the original uncropped photo at 300 ppi or higher. Verify the printer's template, RGB handling, proof and cover upload order. See [printer research and design decisions](docs/architecture.md).

## Development

Use Python 3.12 and Node 24. Activate the virtual environment before Playwright so its temporary API server can import the dependencies.

```sh
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements-dev.txt
npm ci --prefix frontend
npm run build --prefix frontend
python -m uvicorn dotbook.api:create_app --factory --host 127.0.0.1 --port 8000
```

For hot reload run `npm run dev --prefix frontend` in another terminal. Vite proxies the local API. After the initial install the application needs no Internet connection.

```sh
ruff check
ruff format --check
mypy dotbook
python -m pytest
DOTBOOK_BENCH=1 python -m pytest -s tests/test_performance.py
cd frontend
npm run lint
npm run format
npm test
npm run build
npx playwright install chromium
npm run e2e
```

Playwright uses a temporary SQLite directory and port 18739. Set `DOTBOOK_PROOFS` to an absolute directory outside Git for screenshots. The PDF tests check fonts, dimensions, cell positions, rendered pixels, marker correspondence and print margins. The [quality comparison](docs/quality.md) uses two photos included with scikit-image. The four bundled illustrations are original synthetic examples.

[Roadmap](docs/roadmap.md) · [Project conventions](AGENTS.md)
