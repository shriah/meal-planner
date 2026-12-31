import { expect, it } from 'vitest'
import { isEasyToGuess } from './weak-password'

const EMAIL = 'asha.kulkarni@example.com'

it.each(['1234567890', 'password123', 'Password1!', 'qwertyuiop', 'aaaaaaaaaa', EMAIL, 'Asha.Kulkarni@Example.com', 'asha.kulkarni', 'Asha.Kulkarni1'])('refuses %s', (password) => {
  expect(isEasyToGuess(password, EMAIL)).toBe(true)
})

it.each(['correct horse battery', 'masala dosa', 'x7#kPq92mL', 'aloo paratha on sundays'])('takes %s', (password) => {
  expect(isEasyToGuess(password, EMAIL)).toBe(false)
})
