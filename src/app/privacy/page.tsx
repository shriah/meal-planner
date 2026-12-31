import type { Metadata } from 'next'
import { OPERATOR, isPlaceholder } from './operator'

export const metadata: Metadata = { title: 'Privacy' }

/** Change it whenever a section changes. */
const LAST_CHANGED = '31 December 2026'

function Operator({ field }: { field: keyof typeof OPERATOR }) {
  const value = OPERATOR[field]
  return isPlaceholder(value) ? <mark>{value}</mark> : <>{value}</>
}

/** One entry a topic. Each says only what the app does today; a feature that stores or sends something new adds its own. */
const SECTIONS: { title: string; body: React.ReactNode }[] = [
  {
    title: 'What is kept in your browser',
    body: (
      <>
        <p>
          Your dishes, categories, parts, tags, rules, weekly plans and locks are stored in this browser, on this device. So
          are the app’s notices and the assistant’s on or off setting and Gemini key, if you use it. The key is stored as plain text.
        </p>
        <p>
          We do not have a copy. Clearing this site’s data in your browser’s settings deletes all of it, and we cannot bring
          it back. Anyone who uses this browser can see it.
        </p>
      </>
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
          the address in memory for about a minute after an export or an error report, to stop one visitor making too many.
          It does not write it down. <Operator field="host" />, which runs the server, may keep its own logs of visits.
        </p>
        <p>There are no ads, no visitor tracking and no cookies.</p>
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
      {SECTIONS.map(({ title, body }) => (
        <section key={title} className="space-y-2">
          <h2 className="text-lg font-semibold">{title}</h2>
          <div className="space-y-2 text-sm">{body}</div>
        </section>
      ))}
    </article>
  )
}
