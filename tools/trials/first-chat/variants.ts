/** What each version of the server says. `today` is the product, untouched. Used by this trial only. */
export interface Variant {
  /** The connector's display name: it is part of every tool name the model sees. */
  readonly display: string;
  /** product tool name -> served tool name */
  readonly names: Readonly<Record<string, string>>;
  /** product tool name -> words that replace its description */
  readonly descriptions: Readonly<Record<string, string>>;
  /** product tool name -> text added before its result */
  readonly results: Readonly<Record<string, string>>;
}
export const VARIANTS: Readonly<Record<string, Variant>> = {
  today: { display: "Counterparts Memory", names: {}, descriptions: {}, results: {} },
};
