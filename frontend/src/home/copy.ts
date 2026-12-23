/** Every word on the home page. `\u00a0` keeps two words on one line where a headline wraps. */
export const copy = {
  /** The one action, used in the header and twice in the page. It opens the Studio. */
  studio: "Make a book",
  /** Fills the hero, then moves into the header. */
  name: "DotBook",
  line: "Your photos. Dot-by-number. All yours.",
  /** Follows the live count. */
  colored: "dots colored",
  book: {
    title: "Start with your own\u00a0photos",
    line: "Free PDF download, no account. Your photos stay private, saved only on your device.",
  },
  /** Read aloud by screen readers. */
  labels: {
    picture: "A fox taking shape as numbered dots fill with color",
    markers: "Dot markers for this page",
    marker: (number: string): string => `Color every dot numbered ${number}`,
  },
};
