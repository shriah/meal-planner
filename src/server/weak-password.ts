import { ZxcvbnFactory } from '@zxcvbn-ts/core'
import { adjacencyGraphs, dictionary } from '@zxcvbn-ts/language-common'

// Which passwords are refused however long they are. Only for the server: the lists of common passwords and words are large.

let made: ZxcvbnFactory | undefined
const zxcvbn = () => (made ??= new ZxcvbnFactory({ graphs: adjacencyGraphs, dictionary }))

/** zxcvbn's own words for its scores: 0 is "too guessable", 1 "very guessable", under a million guesses. */
const LEAST_SCORE = 2

/** Whether a password is a common one, a simple pattern, or little more than the person's email. */
export function isEasyToGuess(password: string, email: string): boolean {
  return zxcvbn().check(password, [email, email.split('@')[0]]).score < LEAST_SCORE
}
