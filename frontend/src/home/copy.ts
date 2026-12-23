/** Every word on the home page. `\u00a0` keeps two words on one line where a headline wraps. */
export const copy = {
  /** The one action, used in the header and twice in the page. */
  studio: "Open Studio",
  opening: {
    title: "Make a coloring\u00a0book from your\u00a0photos",
    line: "Each photo becomes a page of numbered dots. Whoever colors it won’t know which photo you picked until they start.",
  },
  counter: {
    /** Follows the live number. */
    unit: "dots colored",
    line: "On this page, 03 means orange. The key tells you which marker to use for each number.",
    /** Takes the place of the line above once every dot is colored. */
    finished:
      "This fox uses 14 colors. Enter the colors of your own markers and DotBook will use only those.",
  },
  book: {
    title: "Make and download your\u00a0book for\u00a0free",
    privacy:
      "You don’t need an account. Your photos and books are private. They’re saved only in your browser on this device.",
    print: "Print the PDF at home or send it to a print shop.",
  },
  /** Read aloud by screen readers. */
  labels: {
    picture: "A fox taking shape as numbered dots fill with color",
    markers: "Dot markers for this page",
    marker: (number: string): string => `Color every dot numbered ${number}`,
  },
};
