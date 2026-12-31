import { ProblemScreen } from '@/components/ProblemScreen'

/** Says the same for a link that was switched off, replaced, deleted with its account, or never existed. */
export default function NoSuchLink() {
  return (
    <ProblemScreen title="This link does not work any more">
      <p>It was switched off or replaced. Ask the person who sent it for a new one.</p>
    </ProblemScreen>
  )
}
