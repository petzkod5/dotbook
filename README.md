# DotBook

A local-first app for creating mystery dot color-by-number coloring books from personal photographs.

## Run locally

Requires Python 3.10+.

```bash
python -m venv .venv
source .venv/bin/activate  # Windows: .venv\Scripts\activate
pip install -r requirements.txt
streamlit run app.py
```

Upload one or more photos, adjust dot density and colors, and export a vector PDF. The same palette is used across every page. You can also paste a marker palette as comma-separated hex colors (in marker-number order).

## Printing

- US Letter (8.5 x 11 in), portrait.
- 0.75-inch left binding clearance for Wire-O or spiral binding.
- Print single-sided at actual size (100%), on smooth uncoated marker-friendly paper.
- Test your marker set on the chosen paper before printing the whole book.
- Optional solution pages at the end; the preview is not printed on puzzle pages.
- Hex values are approximations of physical marker ink; measure or visually match actual swatches.

## Development

```bash
pip install -r requirements-dev.txt
python -m pytest
```

The image conversion engine is separate from the Streamlit UI. Photos are processed in memory by the running app and are not uploaded to a third-party image conversion service. Keep the app local or secure it before hosting.

## Roadmap

- Interactive crop and background editing
- Marker brand palettes and swatch calibration
- Per-page settings and layout presets
- Project persistence and ordering
- Custom covers, dedication, and separate print-ready cover files
- Packaging and print proof tests
