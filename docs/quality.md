# Image quality review

Use **Photo → Replace background → Select subject** for a busy background. Draw around the whole subject on the crop or open **Box position** for keyboard controls. Check **Adjusted**, especially hair, ears, fur and shadows. The box follows the cropped frame, so recheck after reframing. Anything outside the box is treated as background. Switch back to **Plain backdrop** for flat backgrounds. Both tools run locally.

## Reproduce the comparison

```sh
mkdir -p .artifacts
DOTBOOK_PROOFS=.artifacts uv run --locked python -m pytest -q -s tests/test_quality.py
```

This uses the [scikit-image sample files](https://scikit-image.org/docs/stable/api/skimage.data) shipped in the wheel, including NASA's public-domain astronaut and Stefan van der Walt's CC0 Chelsea, plus DotBook's synthetic Alpine Glow. The test reads local files directly. It never contacts an image host. The optional contact sheets put each crop next to the actual answer and numbered PDF rendered at 144 dpi. The comparison uses Letter, 0.5 mm gaps, circular cells, face enhancement and a separate 16-color automatic palette per subject and diameter. Repeated assignments are checked for equality.

## Results

Each triple is ordered by diameter, 3 / 3.5 / 5 mm. Contrast is the 95th minus 5th percentile of CIELAB lightness. The reveal measurement uses assigned marker colors, excluding the white spaces. Detail measures the same span around the eyes or sunlit ridge. It indicates distinct tones, not identity recognition.

| Subject | Source contrast | Reveal contrast | Detail contrast | Most used pen |
| --- | ---: | ---: | ---: | ---: |
| Portrait | 87 | 84 / 85 / 87 | 76 / 60 / 69 | 18 / 17 / 17% |
| Cat | 43 | 44 / 43 / 36 | 50 / 49 / 55 | 15 / 14 / 17% |
| Sunset | 74 | 77 / 72 / 72 | 68 / 72 / 71 | 25 / 25 / 24% |

- All 16 pens appeared on each page. The portrait's suit, helmet and silhouette read well. The 5 mm face lost much of its expression. Use a tighter crop for faces or try 3–3.5 mm after testing the nib. The cat's pupils and the sun against the ridge held up at all three sizes. The larger circles lost fine whiskers and trees.
- At page scale none of the nine uncolored grids showed an obvious subject silhouette in this visual review. The 95th to 5th percentile range was 2 out of 255 grayscale levels in each numbered grid after averaging over roughly four by four cells. Headings and legends were excluded. Close inspection of repeated numbers or the palette can still give clues. This was a digital comparison without a blinded reader panel.
- The local LBP cascade bundled with scikit-image found the upright face in all three crops. It detected no faces in the upside-down controls, cat or landscape. Detection runs on a copy up to 384 pixels per side and scales the resulting boxes back to the working image for sharpening. Keep enhancement optional and check orientation first. This tiny set cannot establish demographic performance.
- On a synthetic orange ellipse over a two-tone checkerboard the foreground intersection over union was 0.333 for connected corners and 1.000 for selected GrabCut. Both masks repeated exactly. The new path uses OpenCV's existing implementation with a fixed seed and a 320-pixel working edge. No model weights or external inference are required. Fine edges and similar foreground and background colors remain challenging. The fox example illustrates that a tight selection can cut off cheeks and that foliage can leave gaps.
