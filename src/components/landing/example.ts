/**
 * The hero example. The founder's decision 7: a post about Kely, made in Kely with Kely's own brand. Until a real run is
 * stored here, the text is written by hand and the badge says "Example", never "Real output".
 */
export type LandingExample = {
  badge: string;
  caption: string;
  byline: string;
  paragraphs: string[];
  source?: string;
  slide: { kind: "drawn"; alt: string } | { kind: "image"; src: string; alt: string };
};

export const LANDING_EXAMPLE: LandingExample = {
  badge: "Example",
  caption: "Written for this page to show how Kely lays out a post and its first slide.",
  byline: "LinkedIn",
  paragraphs: [
    "Most AI post tools start writing the moment you type a topic. Kely doesn't.",
    "First it reads your site. Then it asks you three questions it can't answer from there: what happened, what changed in numbers, what went wrong.",
  ],
  slide: { kind: "drawn", alt: "A dark slide in Kely's colours reading 'Three questions before a single word.'" },
};
