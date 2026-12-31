import type { Metadata } from 'next'
import { hasAccounts } from '@/services/account-rules'
import { OPERATOR, isPlaceholder } from './operator'

export const metadata: Metadata = { title: 'Privacy' }

/** Change it whenever a section changes. */
const LAST_CHANGED = '31 December 2026'

function Operator({ field }: { field: keyof typeof OPERATOR }) {
  const value = OPERATOR[field]
  return isPlaceholder(value) ? <mark>{value}</mark> : <>{value}</>
}

/** One entry a topic. Each says only what the app does today; a feature that stores or sends something new adds its own. */
const sections = (): { title: string; body: React.ReactNode; onlyWithAccounts?: true }[] => [
  {
    title: 'What is kept in your browser',
    body: (
      <>
        <p>
          Your dishes with their ingredients, categories, parts, tags, rules, weekly plans, locks and shopping lists are stored
          in this browser, on this device. So are the app’s notices and the assistant’s on or off setting and Gemini key, if you use it. The key is stored as plain text.
        </p>
        <p>
          {hasAccounts() ? 'Without an account we' : 'We'} do not have a copy. Clearing this site’s data in your browser’s settings then deletes all of
          it, and we cannot bring it back. Anyone who uses this browser can see it.
        </p>
      </>
    ),
  },
  {
    title: 'If you make an account',
    onlyWithAccounts: true,
    body: (
      <>
        <p>
          An account is optional. With one, our server keeps your email address, your password in a scrambled form that cannot be
          read back, and the latest copy of your planner: dishes, rules, plans, notes and the rest of what this browser stores for it.
          The Gemini key is not part of it. The copy is not encrypted in a way that hides it from us, but we do not use it for
          anything except giving it back to your devices and showing your share link.
        </p>
        <p>
          The data is stored by <Operator field="databaseHost" />.
        </p>
        <p>
          We send you an email only to finish a new account, to set a new password, or when somebody signs up with an address that
          already has an account. Resend, an email company, delivers it: it receives your address and the email with its link, and keeps them for
          30 days. The emails have no pictures and nothing that tells us whether you opened them.
        </p>
        <p>
          If a new account is not finished through its email, the address is deleted after a week, as other people sign up.
        </p>
        <p>
          You can delete the account in Settings. Your email, password, the stored planner and the share link are deleted at once;
          the database company’s own backups may hold them a little longer. The planner in your browser stays.
        </p>
      </>
    ),
  },
  {
    title: 'If you share a link',
    onlyWithAccounts: true,
    body: (
      <p>
        A share link shows the day, meal and dish names of this week and the next to anyone who has the address. It does not show
        your email, rules, notes or other dishes. It asks search engines not to list it. It works until you replace it, switch it off
        or delete your account. Opening one stores nothing in the reader’s browser.
      </p>
    ),
  },
  {
    title: 'Saving a plan as an image',
    body: (
      <p>
        When you press “Export PNG”, the week and its dish names are sent to our server, which draws the image and sends it
        back. The server does not keep the plan or the image.
      </p>
    ),
  },
  {
    title: 'When something breaks',
    body: (
      <p>
        If the app hits an error, it sends our server the kind of error and where in our code it happened, and the server
        writes that to its log. The report does not include the error’s message, the page address, your dishes, your plans or your key.
      </p>
    ),
  },
  {
    title: 'The rules assistant',
    body: (
      <>
        <p>
          The assistant is off unless you switch it on or gave it a key before this setting existed. When you ask it something, your browser sends Google your messages from
          that chat, the names of your parts, categories and tags, and the dishes, rules and planned meals that matter to the question.
          It uses your own Gemini key and does not go through our server.
        </p>
        <p>
          Google’s{' '}
          <a href="https://ai.google.dev/gemini-api/terms" target="_blank" rel="noreferrer" className="underline underline-offset-4">Gemini API terms</a>{' '}
          say what it does with this. With a free key, it may use it to improve its products, and people may read it.
        </p>
      </>
    ),
  },
  {
    title: 'Visiting the site',
    body: (
      <>
        <p>
          Like any website, our server receives your network address when your browser asks it for something. The app holds
          the address in memory for about a minute when you use an export{hasAccounts() ? ', an error report, your account or a share link' : ' or an error report'}, to stop one
          visitor making too many requests. {hasAccounts() && <>When someone signs up, signs in, asks for or sets a password or deletes an account, it is also
          stored with a count of the tries, to stop password guessing. Such an entry is
          deleted a day or more later, as other people sign in, and is not linked to an account. Tries to sign in, and emails asked for, are also counted for
          the address they name, kept in a scrambled form for about as long. </>}<Operator field="host" />, which runs the server, may keep its own logs of visits.
        </p>
        <p>There are no ads and no visitor tracking. {hasAccounts() ? <>There are two cookies, set only if you sign in or set a password. One keeps you signed in. The other stays
          for a year and says that this browser has signed in to your account before, so that someone guessing at your password cannot keep you out.</> : 'There are no cookies.'}</p>
      </>
    ),
  },
  {
    title: 'Who runs this',
    body: (
      <p>
        Food Planner is run by <Operator field="name" />. Questions about privacy: <Operator field="contact" />.
      </p>
    ),
  },
]

export default function PrivacyPage() {
  return (
    <article className="mx-auto max-w-2xl space-y-8 px-4 py-8 sm:px-8">
      <header className="space-y-2">
        <h1 className="text-[28px] font-semibold font-heading">Privacy</h1>
        <p className="text-sm text-muted-foreground">Last changed {LAST_CHANGED}</p>
      </header>
      {sections().filter(({ onlyWithAccounts }) => !onlyWithAccounts || hasAccounts()).map(({ title, body }) => (
        <section key={title} className="space-y-2">
          <h2 className="text-lg font-semibold">{title}</h2>
          <div className="space-y-2 text-sm">{body}</div>
        </section>
      ))}
    </article>
  )
}
