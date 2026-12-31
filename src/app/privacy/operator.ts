/**
 * Who runs this app and where, for the privacy page. Change these when running your own copy. A value in [square brackets]
 * is a placeholder, and the page shows it highlighted.
 */
export const OPERATOR = {
  name: 'Harish',
  contact: 'shriah@gmail.com',
  host: 'Vercel',
  databaseHost: 'Neon',
}

export const isPlaceholder = (value: string) => /^\[.*\]$/.test(value)
