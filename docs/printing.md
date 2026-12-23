# Print preparation

**Export PDF** checks every puzzle at the saved revision. It reports trim, the smallest effective label and the minimum spacing left after the outline. For noncircular cells the reported gap is a conservative lower bound based on the enclosing circle. Interior and combined exports reject labels below 4 pt. If a puzzle fails, reduce dots across, increase physical diameter or choose a larger sheet. A successful layout check does not predict how a nib behaves on paper.

## Download the test kit

Choose **Export PDF → Download Letter proof kit** or open `/api/print-proof.pdf` directly on the private server. This endpoint uses no book or photo. The six-page kit is always portrait US Letter, white margins, no bleed, 0.75 inch left Wire-O clearance, 0.375 inch outside margins. It is independent of the open project's trim and printer selector.

1. Obtain the printer's template and check that it accepts the test sheet without scaling. Request a bound sample on the intended smooth uncoated stock, printed at 100%, duplex, flipping on the long edge. Keep all six pages in order. For a higher minimum page count, repeat the whole six-page set or request a test insert. Keep the same side parity.
2. On pages 1 and 2 check both rules, trim dimensions, red live-area ticks and the nearest hole. The reverse mirrors the binding margin. Stop and correct the scaling if a rule measures short or long.
3. On page 3 test 4–7 pt labels, 3–5 mm circles, three gaps and four outlines. Measure real ink after drying. Inspect the blank page 4 and a spare sheet below it. Repeat on a fresh copy for each ink family.
4. On page 5 compare four measured swatches and a colored mini-puzzle with its synthetic reference. Use controlled lighting and record the pen codes, measured hex values, print conversion and differences. Inspect page 6 for transfer. No target color represents a brand specification.
5. Record the remaining checks in the [roadmap](roadmap.md) after the proof is in hand. Keep identifying order details and any personal book proofs private. Reproof changes to stock, pen, press or binding.

## Choose the file for the order

- **Interior** omits covers. Single-sided exports only printed faces. Double-sided mirrors margins on even pages. Blank backs inserts an unprinted page after every printed face, including front matter and answers. Avoid applying blank insertion twice.
- **Covers** supplies two outside faces in front, back order. The back mirrors the punch side. Photo covers use original oriented pixels at 300 ppi or more. Small photos print smaller. Other covers use vector artwork.
- **Combined** is a duplex file in reading order. Front cover, blank inside front, interior, blank inside back, back cover. The inside front blank puts the first interior page on a recto, and an odd interior gets one blank before the inside back cover so the back cover lands on a verso. Single-sided and double-sided books both print the combined interior on both sides with mirrored verso margins. Blank backs still inserts an unprinted page after every printed face. Check the actual page count and side assignment in the proof.
- **Front matter.** When the book has both How to color and a marker reference, they share one page. The reference uses as many columns as its widest entry allows, and tightens row spacing from 22 pt to no less than 17 pt when that keeps it on one sheet. On Letter, 48 and 128 default markers fit on one front page.
- **Cover images.** Front and back covers can use the first or last mosaic, any page photo, or an uploaded image that is not a puzzle page. Uploaded cover images are stored with the book and travel in the project archive. Like photo covers, they print at 300 ppi or less and smaller images print smaller.
- Bleed expands the media box with white space outside trim. The editor does not extend artwork to the edge. These are RGB vector PDFs with embedded text, without a press-specific CMYK conversion or PDF/X certification. Confirm the printer's preferred conversion. The guidance selector gives advice and leaves project settings unchanged.

### DocuCopies

The [book order form](https://www.docucopies.com/order/BOOKS/) counts printed covers and distinguishes printed sides and cover options. Confirm which cover faces are printed and whether the job expects separate files. Use the single-sided interior if the printer supplies the backs. For a duplex file keep intended blanks in reading order. The [file setup instructions](https://www.docucopies.com/online-printing-resources/setting-up-files-for-print/) specify a 0.25 inch white margin for no bleed. Their [Wire-O guidance](https://www.docucopies.com/order/WIRE-O-BOUND-CATALOGS/) recommends at least 0.5 inch at the binding. Verify any bleed option against the order's template.

### Mixam

The [file setup guidance](https://mixam.com/support/filesetup) and [bleed table](https://mixam.com/support/bleed) call for a 0.6 inch binding margin, 0.25 inch outside clearance and 0.125 inch bleed for Wire-O and coil. Use the current template. For [Wire-O submission](https://mixam.com/support/fileformats) the combined PDF is in front-to-back order. Keep the intentional blank pages and check every face in the [upload preview](https://mixam.com/support/file-upload-guide). Neither printer has been physically qualified for this book.
