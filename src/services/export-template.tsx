/** @jsxImportSource satori/jsx */
import type { ExportPlanPayload } from '@/services/export-schema'
import type { DayOfWeek } from '@/types/plan'
import type { MealSlot } from '@/types/preferences'

// Slot color palette from UI-SPEC
const SLOT_COLORS: Record<MealSlot, { bg: string; text: string }> = {
  breakfast: { bg: '#fef9c3', text: '#78350f' },
  lunch:     { bg: '#dcfce7', text: '#14532d' },
  dinner:    { bg: '#dbeafe', text: '#1e3a5f' },
}

const SLOT_LABELS: Record<MealSlot, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
}

const DAY_LABELS: Record<DayOfWeek, string> = {
  monday: 'Monday', tuesday: 'Tuesday', wednesday: 'Wednesday',
  thursday: 'Thursday', friday: 'Friday', saturday: 'Saturday', sunday: 'Sunday',
}

const ALL_SLOTS: MealSlot[] = ['breakfast', 'lunch', 'dinner']

const DAYS: DayOfWeek[] = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']

// The repeated blocks are components because Satori's types take a `key` on a component but not on a plain tag.
function SlotPill({ slot, text }: { slot: MealSlot; text: string }) {
  const colors = SLOT_COLORS[slot]
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: colors.bg,
        borderRadius: 6,
        padding: '6px 10px',
        marginBottom: 4,
      }}
    >
      <div style={{ fontSize: 11, fontWeight: 600, color: colors.text, marginBottom: 2 }}>
        {SLOT_LABELS[slot].toUpperCase()}
      </div>
      <div style={{ fontSize: 13, color: colors.text, wordBreak: 'break-word' }}>
        {text}
      </div>
    </div>
  )
}

function DayBlock({ day, slots }: { day: DayOfWeek; slots: ExportPlanPayload['slots'] }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', marginBottom: 12 }}>
      <div style={{ fontSize: 16, fontWeight: 600, color: '#1a1a0a', marginBottom: 4 }}>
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
        backgroundColor: '#ffffff',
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
          borderBottom: '2px solid #e5e5e5',
          paddingBottom: 12,
        }}
      >
        <div style={{ fontSize: 20, fontWeight: 600, color: '#1a1a0a' }}>Food Planner</div>
        <div style={{ fontSize: 14, color: '#6b6b55' }}>{weekLabel}</div>
      </div>

      {/* Day rows */}
      {DAYS.map(day => <DayBlock key={day} day={day} slots={slots} />)}
    </div>
  )
}
