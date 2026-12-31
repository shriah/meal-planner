import type { Metadata } from 'next'
import { headers } from 'next/headers'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ProblemScreen } from '@/components/ProblemScreen'
import { cn } from '@/lib/utils'
import { logFailure } from '@/server/log'
import { createRateLimit, RequestRefused } from '@/server/request-guard'
import { sharedPlanFor } from '@/server/share-link'
import type { SharedMeal, SharedPlan, SharedWeek } from '@/server/shared-plan'
import { hasAccounts } from '@/services/account-rules'
import { formatWeekLabel } from '@/services/week-utils'

/** Search engines are also told by a header (`next.config.ts`), which covers a dead link's page. */
export const metadata: Metadata = {
  title: 'Weekly plan',
  description: 'A week of meals, shared from Food Planner.',
  robots: { index: false, follow: false },
}

const checkRate = createRateLimit({ perClient: 60, perInstance: 1200 })

/** Never throws: Next would log a database error with its message, which quotes the link's token. */
async function loadPlan(token: string): Promise<SharedPlan | null | 'busy' | 'failed'> {
  try {
    await checkRate({ headers: await headers() })
    return await sharedPlanFor(token)
  } catch (error) {
    if (error instanceof RequestRefused) return 'busy'
    logFailure('Showing a shared plan failed', error)
    return 'failed'
  }
}

/** The read-only week behind a share link. It uses nothing of the visitor's browser, and needs no account. */
export default async function SharedPlanPage({ params, searchParams }: PageProps<'/share/[token]'>) {
  const { token } = await params
  const showNext = (await searchParams).week === 'next'
  const plan = hasAccounts() ? await loadPlan(token) : null
  if (plan === null) notFound()
  if (plan === 'busy') return <ProblemScreen title="Too many requests"><p>Wait a minute, then open the link again.</p></ProblemScreen>
  if (plan === 'failed') return <ProblemScreen title="The plan could not be shown"><p>Something went wrong on our side. Open the link again in a moment.</p></ProblemScreen>

  const week = showNext ? plan.nextWeek : plan.thisWeek
  const tabs = [{ label: 'This week', href: `/share/${token}`, on: !showNext }, { label: 'Next week', href: `/share/${token}?week=next`, on: showNext }]

  return (
    <div className="mx-auto max-w-2xl space-y-6 px-4 py-6 text-sm sm:px-8">
      <header className="space-y-3">
        <div>
          <h1 className="text-xl font-semibold font-heading">Weekly plan</h1>
          <p className="text-muted-foreground">{formatWeekLabel(week.weekStart)}</p>
        </div>
        <nav aria-label="Week" className="flex gap-2">
          {tabs.map(({ label, href, on }) => (
            <Link key={href} href={href} prefetch={false} aria-current={on ? 'page' : undefined} className={cn('rounded-md border px-3 py-2 font-medium', on ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted')}>
              {label}
            </Link>
          ))}
        </nav>
      </header>

      {week.days.length === 0 ? <p>Nothing is planned for {showNext ? 'next' : 'this'} week yet.</p> : <Days week={week} today={plan.today} />}

      <p className="border-t pt-4 text-muted-foreground">
        {plan.savedAt
          ? `This is the plan as last saved to its owner’s account, on ${plan.savedAt}. Open the link again for the latest.`
          : 'Its owner has not saved a plan to their account yet.'}
      </p>
    </div>
  )
}

const MEAL_NAMES: Record<SharedMeal['meal'], string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner' }

const dayLabel = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' })

function Days({ week, today }: { week: SharedWeek; today: string }) {
  return (
    <div className="space-y-4">
      {week.days.map(({ day, date, meals }) => (
        <section key={day} aria-labelledby={day} className={cn('rounded-lg border p-4', date === today && 'border-primary bg-primary/5')}>
          <h2 id={day} className="mb-2 flex items-center gap-2 font-semibold">
            {dayLabel(date)}
            {date === today && <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground">Today</span>}
          </h2>
          <dl className="space-y-2">
            {meals.map((meal) => (
              <div key={meal.meal} className="grid grid-cols-[5rem_1fr] gap-2">
                <dt className="text-muted-foreground">{MEAL_NAMES[meal.meal]}</dt>
                <dd><Dishes meal={meal} /></dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  )
}

function Dishes({ meal: { skipped, dishes } }: { meal: SharedMeal }) {
  if (skipped) return <span className="text-muted-foreground">Skipped, nothing to cook</span>
  if (dishes.length === 0) return <span className="text-muted-foreground">Nothing planned</span>
  return (
    <ul>
      {dishes.map(({ name, leftOverFrom }, i) => (
        <li key={i}>{name}{leftOverFrom && <span className="text-muted-foreground"> (left over from {leftOverFrom})</span>}</li>
      ))}
    </ul>
  )
}
