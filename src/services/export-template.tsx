/** @jsxImportSource satori/jsx */
import { MEAL_SLOTS } from '@/lib/meal-slots'
import { TOKEN_HEX } from '@/lib/token-hex'
import type { ExportPlanPayload } from '@/services/export-schema'
import type { DayOfWeek } from '@/types/plan'
import type { MealSlot } from '@/types/preferences'

const DAY_LABELS: Record<DayOfWeek, string> = {
  monday: 'Monday', tuesday: 'Tuesday', wednesday: 'Wednesday',
  thursday: 'Thursday', friday: 'Friday', saturday: 'Saturday', sunday: 'Sunday',
}

const ALL_SLOTS: MealSlot[] = ['breakfast', 'lunch', 'dinner']

const DAYS: DayOfWeek[] = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']

// The repeated blocks are components because Satori's types take a `key` on a component but not on a plain tag.
function SlotPill({ slot, text }: { slot: MealSlot; text: string }) {
  const ink = TOKEN_HEX[`${slot}-ink`]
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: TOKEN_HEX[slot],
        borderRadius: 6,
        padding: '6px 10px',
        marginBottom: 4,
      }}
    >
      <div style={{ fontSize: 11, fontWeight: 600, color: ink, marginBottom: 2 }}>
        {MEAL_SLOTS[slot].label.toUpperCase()}
      </div>
      <div style={{ fontSize: 13, color: ink, wordBreak: 'break-word' }}>
        {text}
      </div>
    </div>
  )
}

function DayBlock({ day, slots }: { day: DayOfWeek; slots: ExportPlanPayload['slots'] }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', marginBottom: 12 }}>
      <div style={{ fontSize: 16, fontWeight: 600, color: TOKEN_HEX.foreground, marginBottom: 4 }}>
        {DAY_LABELS[day]}
      </div>
      {ALL_SLOTS.map(slot => (
        <SlotPill key={slot} slot={slot} text={slots.find(s => s.day === day && s.meal_slot === slot)?.text || '—'} />
      ))}
    </div>
  )
}

export function buildPlanElement(payload: ExportPlanPayload) {
  const { slots, weekLabel } = payload

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: 390,
        boxSizing: 'border-box',
        backgroundColor: TOKEN_HEX.card,
        fontFamily: 'Inter',
        padding: 24,
      }}
    >
      {/* Header */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          marginBottom: 16,
          borderBottom: `2px solid ${TOKEN_HEX.border}`,
          paddingBottom: 12,
        }}
      >
        <div style={{ fontSize: 20, fontWeight: 600, color: TOKEN_HEX.foreground }}>Food Planner</div>
        <div style={{ fontSize: 14, color: TOKEN_HEX['muted-foreground'] }}>{weekLabel}</div>
      </div>

      {/* Day rows */}
      {DAYS.map(day => <DayBlock key={day} day={day} slots={slots} />)}
    </div>
  )
}
