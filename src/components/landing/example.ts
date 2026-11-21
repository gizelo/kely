/**
 * The hero example: a real post Kely made about itself, in Kely's own brand (Robert's decision 7). The text, the
 * source and the cover are copied unchanged from that run; `docs/studio-reports/ui.md` records which post it was.
 */
export type LandingExample = {
  badge: string;
  caption: string;
  byline: string;
  paragraphs: string[];
  source?: { title: string; quote: string };
  slide: { kind: "drawn"; alt: string } | { kind: "image"; src: string; alt: string };
};

export const LANDING_EXAMPLE: LandingExample = {
  badge: "Real output",
  caption: "A post about Kely, made in Kely, in Kely's own brand.",
  byline: "LinkedIn · version 1 of 3",
  paragraphs: [
    "The first version of Kely wrote every post from the company website alone.",
    "The result was the homepage retold with caveats. There was nothing in those posts that a competitor couldn't have posted too.",
    "We changed what Kely asks for before writing. For every post, it now asks three questions about what really happened.",
    "Kely still reads the company's website once and keeps only what it can quote from it. It writes and designs posts for LinkedIn and Instagram, as a single image or a carousel.",
    "Kely writes three versions of a post, each built on a different answer. A separate editor model cuts stock phrases and unsupported claims from the drafts.",
    "The editor doesn't choose the winner. You choose one of the three versions.",
  ],
  source: {
    title: "Built on · Your answer 1",
    quote: "The first version of Kely wrote posts from a company's website alone. Every post came out as the homepage retold with caveats, with nothing in it that a competitor could not post.",
  },
  slide: { kind: "image", src: "/landing/kely-cover.png", alt: "Slide 1 of 5 in Kely's colours: \"The first version. Every post came from the company website alone. The result was the homepage retold.\"" },
};
