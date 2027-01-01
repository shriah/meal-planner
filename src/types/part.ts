/** The four parts the one-time conversion made from the old component types, as their `legacy` marker names them. */
export type ConvertedPartKey = 'base' | 'curry' | 'subzi' | 'extra';
/** Every part a cuisine may start a library with. `side` came with the cuisines that have no curry or subzi. */
export type StartingPartKey = ConvertedPartKey | 'side';

/** A user-visible slot of a meal (Base, Curry, Subzi, Extras; or Main and Side). `varied` = the planner varies it across days. */
export interface PartRecord {
  id: number;
  name: string;
  position: number;
  varied: boolean;
  /** Set on the parts a library started with, whatever they are called now; how code finds them once they can be renamed. */
  legacy?: StartingPartKey;
  created_at: string;
}
