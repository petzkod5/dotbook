# Delivery roadmap

1. **Studio workflow.** Replace Streamlit, add CI and trace a real upload through an adjusted, numbered and colored preview to an embedded-font vector PDF. Verify orientation, assignments, geometry, safe area, deterministic output and a browser download.
2. **Book editing.** Persist multiple projects, upload batches, reorder, copy and remove pages, edit per-page crops and tone, share book settings and round-trip portable projects. Test conflict handling, isolation and malformed files.
3. **Marker matching.** Support measured swatches, marker codes, names, CSV and JSON interchange, fixed numbering and book-wide automatic palettes. Check perceptual matching and palette identity in PDF legends, reference pages and reveals.
4. **Print production.** Add physical presets and custom trim, bleed and binding sides, duplex, covers, front matter and answers. Inspect actual rendered pages and reject settings that cannot fit. Package a private single-container deployment and benchmark a multi-page book.
5. **Proof and refinement.** Compare physical marker proofs against the digital reveal with ink, paper and press profiles recorded. Extend character coverage and printer-specific preflight. Evaluate segmentation and face detail against a consented local test collection. Track these separately from software checks.
6. **Scale and release.** Profile longer books on homelab hardware. Introduce background jobs or PostgreSQL only if measured performance or concurrent use requires it. Exercise restore and authenticated Traefik rollout before offering shared hosting.

## Acceptance record

Milestones 1–4 are implemented in [the Studio PR](https://github.com/petzkod5/dotbook/pull/4). The print workflow now covers extended text, printer-specific preflight, combined duplex files and a downloadable six-page [proof kit](printing.md). The digital [photo comparisons](quality.md) cover [#2](https://github.com/petzkod5/dotbook/issues/2). Milestone 6 uses the authorized isolated Kubernetes lab as its acceptance target. See [operations and recovery](deployment.md) for [#3](https://github.com/petzkod5/dotbook/issues/3).

The [0.2 chart](../deploy/dotbook/README.md) adds deployment profiles, snapshot rotation, validated values and a packaged Helm 3 and 4 test matrix. Keep one writer for each SQLite volume.

The [runtime improvements](architecture.md#preview-and-export-performance) cover indexed thumbnail reads, automatic palette reuse, deferred adjusted previews and reusable vector cells. Regression tests check upgrades from the previous SQLite schema, marker changes across pages, revision handling and matching puzzle and answer cells. The 50-puzzle benchmark remains opt-in.

The browser upload test covers a mixed batch with a 50.3-megapixel photo, checks the working image dimensions and verifies that a saved project retains the original and reopens.

The home page ships at `/`. The browser test opens Studio from both the header and the page content, checks the story at desktop, tablet and phone sizes, and covers reduced motion.

### Deferred physical verification · [#1](https://github.com/petzkod5/dotbook/issues/1)

The software and digital proofs are available. The following measurements require a real bound print and real pens. No printer preset has physical approval.

- [x] Document page order, covers, blank backs and bleed for DocuCopies and Mixam. Check digital geometry, fonts and number-to-swatch assignments.
- [ ] Obtain the current job template and bound proof. Record printer, job, trim, stock weight, finish, binding and punch pattern. Measure both rules, trim, four margins, registration and closest hole on both faces at actual size.
- [ ] Record pen codes, ink family, nib and dried dot diameter. Compare 4–7 pt labels, outlines and gaps. Check feathering, show-through, bleed-through and backing sheet needs.
- [ ] Measure dried swatches, compare the colored puzzle with the reference and record lighting and color conversion. Document recommended settings only when supported by the measurements.
