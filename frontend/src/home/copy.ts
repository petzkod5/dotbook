/** Every word on the home page. Titles are split where wide screens break the line. */
export const copy = {
  /** The one action, used in the header and twice in the page. */
  studio: "Open Studio",
  opening: {
    title: ["Your photos,", "by number."],
    body: "DotBook turns your photos into a mystery dot coloring book. Dab the numbered dots to reveal each picture.",
  },
  /** The number of the current marker follows this title inside a colored dot. */
  dab: {
    title: ["Dab", "every"],
    body: "Find the matching marker. Use it for that number on every page.",
  },
  reveal: {
    title: ["Hello,", "fox."],
    body: "What gave it away first? The pointy ears or that little black nose?",
  },
  book: {
    title: "Make yours next.",
    body: "Choose up to 100 photos. Use one numbered set of markers for the whole book. Export a PDF to print.",
  },
  /** Read aloud by screen readers. */
  labels: {
    picture:
      "Numbered dots reveal an orange fox with a white chest. Three more pages show mountains, a desert and a lighthouse.",
    markers: "Numbered markers",
    marker: (number: string): string => `Color every dot numbered ${number}`,
  },
};
