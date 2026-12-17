# Delivery roadmap

1. **Studio workflow.** Replace Streamlit, add CI and trace a real upload through an adjusted, numbered and colored preview to an embedded-font vector PDF. Verify orientation, assignments, geometry, safe area, deterministic output and a browser download.
2. **Book editing.** Persist multiple projects, upload batches, reorder, copy and remove pages, edit per-page crops and tone, share book settings and round-trip portable projects. Test conflict handling, isolation and malformed files.
3. **Marker matching.** Support measured swatches, marker codes, names, CSV and JSON interchange, fixed numbering and book-wide automatic palettes. Check perceptual matching and palette identity in PDF legends, reference pages and reveals.
4. **Print production.** Add physical presets and custom trim, bleed and binding sides, duplex, covers, front matter and answers. Inspect actual rendered pages and reject settings that cannot fit. Package a private single-container deployment and benchmark a multi-page book.
5. **Proof and refinement.** Compare physical marker proofs against the digital reveal with ink, paper and press profiles recorded. Extend character coverage and printer-specific preflight. Evaluate segmentation and face detail against a consented local test collection. Track these separately from software checks.
6. **Scale and release.** Profile longer books on homelab hardware. Introduce background jobs or PostgreSQL only if measured performance or concurrent use requires it. Exercise restore and authenticated Traefik rollout before offering shared hosting.

## Follow-up issues

- [#1 · Physical marker and bound proof](https://github.com/petzkod5/dotbook/issues/1) covers printer sign-off, paper choice, readability and ink spread.
- [#2 · Portrait and background quality](https://github.com/petzkod5/dotbook/issues/2) covers diverse photo evaluation, missed faces and complex subject masks.
- [#3 · Private homelab rollout](https://github.com/petzkod5/dotbook/issues/3) covers authentication, recovery practice and profiling on target hardware.
