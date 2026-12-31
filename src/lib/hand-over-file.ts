/** Saves a file through the browser's own downloads. */
export function downloadFile(file: Blob, name: string): void {
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  // Some browsers read the file only after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/**
 * Opens the share sheet on a phone or tablet, and downloads the file anywhere else: a computer's share sheet has no way to
 * save a file. A phone that will not open the sheet, as when the file took too long to make, downloads it too.
 */
export async function shareOrDownload(file: File, title: string): Promise<void> {
  const byTouch = window.matchMedia('(pointer: coarse)').matches
  if (byTouch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title })
      return
    } catch (error) {
      // Closing the sheet is a choice, not a failure.
      if (error instanceof DOMException && error.name === 'AbortError') return
    }
  }
  downloadFile(file, file.name)
}
