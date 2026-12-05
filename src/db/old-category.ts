// A category as stored before v29: a category of a starting part also carried the kind of that part. v29 strips it
// from every category that has a part. Only the Dexie upgrades v11 to v28, the one-time conversion (`convertLibrary`)
// and the seed read it.
import type { CategoryRecord } from '@/types/category';

export type CategoryKind = 'base' | 'extra' | 'curry';

export type OldCategory = CategoryRecord & { kind?: CategoryKind };
