/** @vitest-environment happy-dom */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { shareOrDownload } from './hand-over-file';

const file = new File(['png'], 'meal-plan.png', { type: 'image/png' });

/** A browser with a share sheet that answers as told; returns what was shared and downloaded. */
function browser({ touch, share = async () => {}, canShare = () => true }: { touch: boolean; share?: () => Promise<void>; canShare?: () => boolean }) {
  vi.stubGlobal('matchMedia', () => ({ matches: touch }));
  const shared = vi.fn(share);
  Object.assign(navigator, { share: shared, canShare });
  const downloaded: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { downloaded.push(this.download); });
  return { shared, downloaded };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('shareOrDownload', () => {
  it('opens the share sheet on a phone', async () => {
    const { shared, downloaded } = browser({ touch: true });
    await shareOrDownload(file, 'Meal Plan');
    expect(shared).toHaveBeenCalledWith({ files: [file], title: 'Meal Plan' });
    expect(downloaded).toEqual([]);
  });

  it('downloads on a computer, whose share sheet cannot save a file', async () => {
    const { shared, downloaded } = browser({ touch: false });
    await shareOrDownload(file, 'Meal Plan');
    expect(shared).not.toHaveBeenCalled();
    expect(downloaded).toEqual(['meal-plan.png']);
  });

  it('downloads when a phone cannot share files, or will not open the sheet', async () => {
    const without = browser({ touch: true, canShare: () => false });
    await shareOrDownload(file, 'Meal Plan');
    expect(without.downloaded).toEqual(['meal-plan.png']);
    vi.restoreAllMocks();
    const refusing = browser({ touch: true, share: async () => { throw new DOMException('no activation', 'NotAllowedError'); } });
    await shareOrDownload(file, 'Meal Plan');
    expect(refusing.downloaded).toEqual(['meal-plan.png']);
  });

  it('does nothing more when the person closes the share sheet', async () => {
    const { downloaded } = browser({ touch: true, share: async () => { throw new DOMException('closed', 'AbortError'); } });
    await shareOrDownload(file, 'Meal Plan');
    expect(downloaded).toEqual([]);
  });
});
