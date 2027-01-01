import { SetupGate } from '@/components/setup/SetupGate'
import { ShoppingPage } from '@/components/shopping/ShoppingPage'

export default function Page() {
  return <SetupGate><ShoppingPage /></SetupGate>
}
