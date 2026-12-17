from PIL import Image, UnidentifiedImageError
import streamlit as st

from dotbook import build_pdf, convert, grid_size, parse_palette, preview, shared_palette

st.set_page_config(page_title="DotBook", page_icon="🎨", layout="wide")
st.title("DotBook")
st.caption("Turn your photos into mystery dot coloring pages.")

uploads = st.file_uploader("Photos", type=["jpg", "jpeg", "png", "webp"],
                           accept_multiple_files=True)
columns = st.sidebar.slider("Dots across each page", 25, 85, 50)
count = st.sidebar.slider("Maximum automatic palette colors", 2, 48, 24)
custom = st.sidebar.text_area("Optional marker palette (hex, comma-separated)",
                              placeholder="#FFFFFF, #F0B7A1, #582F29")
crop = st.sidebar.checkbox("Crop to fill the page", value=True)
solutions = st.sidebar.checkbox("Include solution pages", value=False)
cols, rows = grid_size(columns)
st.sidebar.caption(f"{cols} × {rows} dots · {cols * rows:,} per picture")

if not uploads:
    st.info("Upload photos to start building your book.")
    st.stop()

try:
    images = []
    for upload in uploads:
        with Image.open(upload) as image:
            image.load()
            images.append(image.copy())
    palette = parse_palette(custom) if custom.strip() else shared_palette(images, count)
    mosaics = [convert(image, columns, palette, crop) for image in images]
except (ValueError, OSError, UnidentifiedImageError, Image.DecompressionBombError) as error:
    st.error(f"Unable to process photos: {error}")
    st.stop()

st.subheader("Shared color palette")
st.write(" · ".join(f"{i + 1}: #{r:02X}{g:02X}{b:02X}"
                    for i, (r, g, b) in enumerate(palette)))
selected = st.selectbox("Preview photo", range(len(images)),
                        format_func=lambda i: uploads[i].name)
left, right = st.columns(2)
left.image(images[selected], caption="Original")
right.image(preview(mosaics[selected]), caption="Completed dot preview")
st.download_button("Download print-ready PDF", build_pdf(mosaics, solutions),
                   file_name="dotbook.pdf", mime="application/pdf",
                   type="primary")
st.caption("US Letter · 0.75-inch binding clearance · Print single-sided at actual size.")
