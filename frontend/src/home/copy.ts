/** Every word on the home page. `\u00a0` keeps two words on one line where a headline wraps. */
export const copy = {
  /** The one action, used in the header and twice in the page. */
  studio: "Open Studio",
  opening: {
    title: "Make a coloring\u00a0book from your\u00a0photos",
    line: "DotBook is free to use. Your photos and books are saved only on your own device.",
  },
  counter: {
    /** Follows the live number. */
    unit: "dots colored",
    line: "The key on each page shows which marker to dab on each numbered dot.",
    /** Takes the place of the line above once every dot is colored. */
    finished:
      "The person you give it to won’t know which photo you picked until they start coloring.",
  },
  book: {
    title: "You can use the\u00a0markers you\u00a0already\u00a0own",
    line: "Enter the colors you have, and DotBook will use only those. You can print the PDF at home or send it to a printer.",
  },
  /** Read aloud by screen readers. */
  labels: {
    picture:
      "A grid of 2,000 numbered dots forms a fox as the dots are colored.",
    markers: "Markers for the fox page",
    marker: (number: string): string => `Color every dot numbered ${number}`,
  },
};
