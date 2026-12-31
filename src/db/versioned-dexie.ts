import Dexie, { type Transaction, type Version } from 'dexie';

type Stores = Parameters<Version['stores']>[0];
type Upgrade = (tx: Transaction) => PromiseLike<unknown> | void;

/**
 * A Dexie database that remembers the versions declared on it, so the same stores and upgrades can be declared on a
 * database of another name. A snapshot from an older version is brought up to date this way (`src/services/snapshot.ts`).
 */
export class VersionedDexie extends Dexie {
  private readonly declarations: { version: number; declare: (v: Version) => void }[] = [];

  /** The newest version declared: the one this code opens the database at. */
  get latestVersion(): number {
    return Math.max(...this.declarations.map((d) => d.version));
  }

  override version(versionNumber: number): Version {
    const version = super.version(versionNumber);
    const recorded: Version = {
      stores: (stores: Stores) => {
        this.declarations.push({ version: versionNumber, declare: (v) => { v.stores(stores); } });
        version.stores(stores);
        return recorded;
      },
      upgrade: (upgrade: Upgrade) => {
        this.declarations.push({ version: versionNumber, declare: (v) => { v.upgrade(upgrade); } });
        version.upgrade(upgrade);
        return recorded;
      },
    };
    return recorded;
  }

  /** An unopened database called `name` with the versions of this one, up to and including `upTo`. */
  copyAs(name: string, upTo = this.latestVersion): Dexie {
    const copy = new Dexie(name);
    for (const { version, declare } of this.declarations) {
      if (version <= upTo) declare(copy.version(version));
    }
    return copy;
  }
}
