/** The four parts the one-time conversion made from the old component types, as their `legacy` marker names them. */
export type ConvertedPartKey = 'base' | 'curry' | 'subzi' | 'extra';

/** A user-visible slot of a meal (Base, Curry, Subzi, Extras). `varied` = the planner varies it across days. */
export interface PartRecord {
  id: number;
  name: string;
  position: number;
  varied: boolean;
  /** Set on the four converted parts; how code finds them once they can be renamed. */
  legacy?: ConvertedPartKey;
  created_at: string;
}
