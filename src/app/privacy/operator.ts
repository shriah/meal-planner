/**
 * OWNER: fill these in before the app is opened to others. Each value in [square brackets] is a placeholder, and the
 * privacy page shows it highlighted until it is replaced.
 */
export const OPERATOR = {
  name: '[your name or company]',
  contact: '[your email address]',
  host: '[your hosting company]',
  databaseHost: '[your database company]',
}

export const isPlaceholder = (value: string) => /^\[.*\]$/.test(value)
