'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { setupChanges, type SetupState } from '@/services/setup-db'
import { setupLibrary } from '@/setup/library'
import { answersFor, askedSteps, CUISINE, isMissing, withoutRows, type Answers } from '@/setup/questions'
import { setupRules, stepOfKey } from '@/setup/rules'
import { hasAccounts } from '@/services/account-rules'
import { QuestionField } from './QuestionField'
import { SetupReview } from './SetupReview'
import { useFinishSetup, useSetupState } from './useSetup'
import { ErrorText } from '@/components/patterns/ErrorText'

/** Guided setup: a few questions, a review, and a planned week. */
export function SetupWizard() {
  const state = useSetupState()
  if (!state) return <div className="px-4 py-8 text-sm text-muted-foreground sm:px-8">Loading…</div>
  return <Steps state={state} />
}

function Steps({ state: live }: { state: SetupState }) {
  const { busy, save, leave } = useFinishSetup()
  // Saving changes what is stored while this page still shows, so it goes on showing what was saved.
  const [saving, setSaving] = useState<SetupState>()
  const state = saving ?? live
  const [firstRun] = useState(live.setup === 'pending')
  const [edited, setEdited] = useState<Answers>({})
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set())
  const [index, setIndex] = useState(0)
  /** Whether Next was pressed without an answer the step needs. */
  const [missed, setMissed] = useState(false)

  const chosen = edited[CUISINE]
  const library = useMemo(() => setupLibrary(state.stored, chosen), [state.stored, chosen])
  const answers = useMemo(() => answersFor(library, edited, state.setup_answers, skipped), [library, edited, state.setup_answers, skipped])
  const steps = useMemo(() => askedSteps(library, answers), [library, answers])
  const current = steps[index]
  const cuisines = answers[CUISINE] ?? []

  // A new step is read from its top, by eye and by screen reader.
  const heading = useRef<HTMLHeadingElement>(null)
  const shownIndex = useRef(index)
  useEffect(() => {
    if (shownIndex.current === index) return
    shownIndex.current = index
    window.scrollTo(0, 0)
    heading.current?.focus({ preventScroll: true })
  }, [index])

  if (steps.length === 0) {
    return (
      <div className="mx-auto max-w-lg space-y-4 px-4 py-8">
        <h1 className="text-xl font-semibold font-heading">Nothing to ask yet</h1>
        <p className="text-sm text-muted-foreground">Guided setup asks about the dishes in your library, and there are none.</p>
        <Button asChild className="h-11 px-4 text-sm"><Link href="/library">Go to the library</Link></Button>
      </div>
    )
  }

  const answer = (stepId: string, questionId: string, ids: string[]) => {
    setSkipped((s) => new Set([...s].filter((id) => id !== stepId)))
    setEdited((e) => ({ ...(questionId === CUISINE ? withoutRows(e) : e), [questionId]: ids }))
    setMissed(false)
  }
  const missing = !!current && current.questions.some(({ question }) => isMissing(library, answers, question))
  // The cuisines decide what else is asked.
  const knowsSteps = library.parts.length > 0 || !firstRun
  const next = () => {
    setMissed(missing)
    if (!missing) setIndex(index + 1)
  }
  const skipStep = () => {
    if (!current) return
    const ids = current.step.questions.map((q) => q.id)
    setSkipped((s) => new Set([...s, current.step.id]))
    setEdited((e) => Object.fromEntries(Object.entries(e).filter(([id]) => !ids.includes(id))))
    setMissed(false)
    setIndex(index + 1)
  }
  const finish = async (andPlan: boolean) => {
    setSaving(live)
    if (!(await save({ library, answers, skipped, cuisines }, andPlan))) setSaving(undefined)
  }
  const turnDown = async () => {
    setSaving(live)
    if (!(await leave({ firstRun, cuisines, answers }))) setSaving(undefined)
  }

  const wanted = current ? [] : setupRules(library, answers)
  const changes = setupChanges(wanted, library.rules, skipped)
  const shown = wanted.filter((w) => !skipped.has(stepOfKey(w.setup_key)!) && !changes.kept.some((r) => r.setup_key === w.setup_key))
  const note = current?.step.note?.(library)
  const isEmpty = library.dishes.length === 0
  // The first run needs these answers to make the library, so only the whole setup can be skipped.
  const mustAnswer = firstRun && !!current?.questions.some(({ question }) => question.required?.(library))
  const big = 'h-11 px-4 text-sm'

  return (
    <div className="mx-auto flex max-w-lg flex-col px-4 pt-4 sm:pt-8">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">Step {index + 1}{knowsSteps && ` of ${steps.length + 1}`}</p>
        <Button variant="ghost" className="h-11 px-3 text-sm text-muted-foreground" disabled={busy !== null} onClick={() => void turnDown()}>
          {firstRun ? 'Skip setup' : 'Close'}
        </Button>
      </div>
      <div aria-hidden className="mt-1 flex gap-1">
        {[...steps.map((s) => s.step.id), 'review'].map((id, i) => <span key={id} className={cn('h-1 flex-1 rounded-full', i <= index ? 'bg-primary' : 'bg-muted')} />)}
      </div>

      <h1 ref={heading} tabIndex={-1} className="mt-6 text-xl font-semibold font-heading outline-none">{current ? current.step.title(library) : 'Here is what will be set up'}</h1>
      {firstRun && index === 0 && (
        <>
          <p className="mt-2 text-sm text-muted-foreground">A few questions, and your first week is planned. You can change everything later.</p>
          <p className="mt-2 text-sm text-muted-foreground">
            Used Food Planner before?{' '}
            {hasAccounts() && <><Link href="/settings#account" className="underline underline-offset-4">Sign in</Link> to your account or </>}
            <Link href="/settings#backup" className="underline underline-offset-4">{hasAccounts() ? 'restore a backup' : 'Restore a backup'}</Link>.
          </p>
        </>
      )}
      {note && <p className="mt-2 text-sm whitespace-pre-line text-muted-foreground">{note}</p>}

      <div className="mt-6 space-y-6 pb-28">
        {missed && missing && <ErrorText>Choose an answer to go on.</ErrorText>}
        {current
          ? current.questions.map(({ question, choices }) => (
            <QuestionField key={question.id} question={question} choices={choices} value={answers[question.id] ?? []} onChange={(ids) => answer(current.step.id, question.id, ids)} />
          ))
          : (
            <>
              <SetupReview wanted={wanted} changes={changes} skipped={skipped} shown={shown} cuisines={cuisines} isEmpty={isEmpty} />
              {!firstRun && !isEmpty && <p className="text-sm text-muted-foreground">Planning the week replaces this week&apos;s meals. Locked dishes stay.</p>}
            </>
          )}
      </div>

      <div className="fixed inset-x-0 bottom-0 border-t bg-background">
        <div className="mx-auto flex max-w-lg items-center gap-2 px-4 py-3">
          {index > 0 && <Button variant="outline" className={big} disabled={busy !== null} onClick={() => { setMissed(false); setIndex(index - 1) }}>Back</Button>}
          <span className="flex-1" />
          {current ? (
            <>
              {!mustAnswer && <Button variant="ghost" className={big} onClick={skipStep}>Skip this</Button>}
              <Button className={big} onClick={next}>Next</Button>
            </>
          ) : isEmpty ? (
            <Button className={big} disabled={busy !== null} onClick={() => void finish(false)}>Go to my library</Button>
          ) : (
            <>
              {!firstRun && <Button variant="outline" className={big} disabled={busy !== null} onClick={() => void finish(false)}>Save only</Button>}
              <Button className={big} disabled={busy !== null} onClick={() => void finish(true)}>
                {busy === 'plan' ? 'Planning your week…' : firstRun ? 'Plan my week' : 'Save and plan'}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
