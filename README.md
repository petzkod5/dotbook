# DotBook Studio

Turn photos into mystery dot coloring books on your own computer. The editor and FastAPI service run together. A book keeps one numbered palette across every page, with separate vector PDFs for the interior and covers.

## Run locally

With Docker Compose installed, run the following in the repository root.

```sh
docker compose up --build -d
docker compose ps
```

Open the [home page](http://127.0.0.1:8000/) or go straight to [DotBook Studio](http://127.0.0.1:8000/studio/). The first time you open Studio, it loads **Wild Escapes**, an editable book of original illustrations. Choose **New book** for a blank project.

Books and uploaded photos stay in your browser's IndexedDB storage and never persist on the server. The FastAPI backend processes decode, preview, preflight, and PDF export requests in memory and discards uploads immediately. The named `telemetry` volume stores only anonymous event counts in `telemetry.sqlite3` (event name, HTTP status, duration, page count) with no PII, photos, or book content. See [deployment and backups](docs/deployment.md).

## Kubernetes

The [Helm chart](deploy/dotbook/README.md) supports public deployments behind Cloudflare (`ingress.public: true`, see `deploy/examples/public.yaml`) as well as private authenticated Traefik, Ingress and Gateway API setups. Start with the [deployment profiles](deploy/examples), supply your own Studio image, and review the controller and storage settings. Scheduled verified SQLite snapshots use a separate volume. The GitHub Actions Helm job packages the chart and validates it on Helm 3 and 4.

## Make a book

1. Choose the folder menu beside the title to rename or switch books. Drop photos on the editor or select **Add photos**. JPEG, PNG, WebP and HEIC still images are supported. For photos over 50 megapixels, Studio automatically resizes a copy before upload and keeps your original in the browser and saved project. If your browser cannot read the format (for example, HEIC), the server’s 50-megapixel limit still applies. The limits are 25 MiB per original, 100 pages and 500 MiB of originals per book.
2. Choose **Photo** and **Adjusted** to frame the subject. Use crop zoom and position to feature faces. Use **Replace background** for a plain backdrop or **Select subject** and draw a box around the part to keep. Compare the crop and mosaic before printing.
3. Choose **Mosaic** for shape and density. For a real marker, turn on **Set dimensions in mm** and set diameter and gap. Dot spacing is measured between the paths, so the printed outline takes some of the gap. Use the wheel or zoom buttons and drag to pan. Double-click to reset.
4. Choose **Edit palette** to enter or sample physical swatches. Automatic colors can change with the pictures and edits. Choose **Apply fixed palette** to lock assignments before you print or order pens. Each page numbers only the markers its picture uses, starting at 01, and its key lists those numbers with each marker's code and name. A marker that is white or nearly white prints no dot and takes no key slot, because the paper is already white. The book-wide reference sheet still lists every marker in palette order. Swatches are approximations. The app contains no manufacturer color claims.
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

Numbers shrink to fit. Interior export rejects labels under 4 pt. Reduce density or increase diameter, especially on A5. Prefer larger dots for accessibility. Vector artwork stays inside the safe area. Bleed adds white space outside the TrimBox. The separate cover PDF contains front and back in reading order. Optional photo covers use the uncropped photo at 300 ppi or higher. Verify the printer's template, RGB handling, proof and cover upload order. See [printer research and design decisions](docs/architecture.md).

## Development

Install [uv](https://docs.astral.sh/uv/getting-started/installation/) (0.13.17 in CI), Node 26.15.0 and npm 12.2.3. Run these commands from the repository root. uv installs Python 3.15.3 from `.python-version` and creates `.venv`. The first sync compiles scikit-image, so install a C/C++ toolchain such as Xcode Command Line Tools on macOS or `build-essential` on Debian or Ubuntu. Docker includes the build tools in a separate stage.

```sh
uv sync --locked
npm ci --prefix frontend
npm run build --prefix frontend
uv run --locked uvicorn dotbook.api:create_app --factory --host 127.0.0.1 --port 8000
```

After changing the bundled examples or the conversion, regenerate the home page art from the examples with `uv run --locked python -m tests.home_pages`.

For hot reload run `npm run dev --prefix frontend` in another terminal. Vite proxies the local API. After the initial install the application needs no Internet connection.

```sh
uv run --locked ruff check
uv run --locked ruff format --check
uv run --locked ty check
uv run --locked python -m pytest
DOTBOOK_BENCH=1 uv run --locked python -m pytest -s tests/test_performance.py
cd frontend
npm run lint
npm run format
npm test
npm run build
npx playwright install chromium
npm run e2e
```

Use `uv add` for runtime dependencies and `uv add --dev` for development tools. Commit the updated `pyproject.toml` and `uv.lock` together. For dependency upgrades run `uv lock --upgrade`, then sync and rerun the checks above. The PDF tests use the newest compatible PyMuPDF release. Its 2.x layout dependency needs an ONNX Runtime wheel for Python 3.15.

The frontend uses the version in `.node-version` and the npm release in `frontend/package.json`. Run `npm run typecheck` in `frontend` to invoke TypeScript 7 via the `typescript-native` alias. ESLint's parser also needs the TypeScript 6 JavaScript API, which npm installs as a peer dependency. Commit `frontend/package-lock.json` with frontend dependency changes.

Linting is strict on purpose. Ruff selects every rule and `pyproject.toml` gives the reason for each exception. ty runs its stricter rule profile with warnings as errors, and pytest runs in strict mode. ESLint allows no warnings. It applies typescript-eslint's strict and stylistic type-checked presets, the React Hooks and React Compiler rules, @eslint-react, strict jsx-a11y and the Vitest, Testing Library and Playwright rules. TypeScript adds `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` and related checks. Fix a finding rather than suppress it. A suppression names one rule and says why, as in `# noqa: S108 Rejected value` or `// eslint-disable-next-line rule -- reason`. Upgrading Ruff, ty or an ESLint plugin can add rules, so review new findings as part of the upgrade.

Playwright starts its server through uv and uses a temporary SQLite directory and port 18739. Set `DOTBOOK_PROOFS` to an absolute directory outside Git for screenshots. The PDF tests check fonts, dimensions, cell positions, rendered pixels, marker correspondence and print margins. The [quality comparison](docs/quality.md) uses two photos included with scikit-image. The four bundled illustrations are original synthetic examples.

[Roadmap](docs/roadmap.md) · [Project conventions](AGENTS.md)
