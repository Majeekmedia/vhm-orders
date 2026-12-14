/** The shape of one featured dish card, shared by the row and the screen. */

export interface FeaturedItemView {
  readonly id: string;
  readonly name: string;
  readonly imageUrl: string | null;
  /** Null when the dish cannot be ordered right now. */
  readonly priceKobo: number | null;
  readonly priceFormatted: string | null;
  /** Editorial badges, e.g. "Signature". First one is shown on the card. */
  readonly tags: readonly string[];
}
