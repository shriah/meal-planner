import { PlanBoard } from '@/components/plan/PlanBoard'
import { SetupGate } from '@/components/setup/SetupGate'

export default function Home() {
  return (
    <SetupGate>
      <PlanBoard />
    </SetupGate>
  )
}
