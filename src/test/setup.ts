import 'fake-indexeddb/auto';
import { vi } from 'vitest';

// `after` needs Next's server around it. Tests run the work at once.
vi.mock('next/server', () => ({
  after: (work: Promise<unknown> | (() => unknown)) => { if (typeof work === 'function') void work(); },
}));
