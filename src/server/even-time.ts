/** Answers leave on a multiple of this, counted from when the request came. */
export const answerTimes = { stepMs: 500 }

/**
 * Does the work, and waits until the next step. A known address takes a few more database reads than an unknown one; this
 * keeps the difference out of how long the answer took.
 */
export async function inEvenTime<T>(work: () => Promise<T>): Promise<T> {
  const start = performance.now()
  try {
    return await work()
  } finally {
    const { stepMs } = answerTimes
    if (stepMs > 0) await new Promise((resolve) => setTimeout(resolve, stepMs - ((performance.now() - start) % stepMs)))
  }
}
