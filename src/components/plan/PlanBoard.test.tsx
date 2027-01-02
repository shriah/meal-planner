// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { PlanBoard } from './PlanBoard'
import type { ComponentRecord } from '@/types/component'
import type { WeeklyPlan } from '@/types/plan'
import type { LibraryLookup } from '@/components/library/LibraryLookup'
import type { PlanProblem, PairedSide } from '@/services/plan-generation'
import type { RuleIssue } from '@/rules'

// Mock next/link
vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>{children}</a>
  ),
}))

const PARTS = [
  { id: 1, name: 'Base' }, { id: 2, name: 'Curry' }, { id: 3, name: 'Subzi' }, { id: 4, name: 'Extras' }, { id: 5, name: 'Dessert' },
].map((p, position) => ({ ...p, position, varied: true, created_at: '' }))

// Build a full 21-slot plan for testing: Base 1, Curry 2 and Subzi 3 in every meal.
function buildFullPlan(): WeeklyPlan {
  const days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const
  const slots = ['breakfast', 'lunch', 'dinner'] as const
  return {
    slots: days.flatMap(day =>
      slots.map(meal_slot => ({
        day,
        meal_slot,
        parts: { 1: [1], 2: [2], 3: [3], 4: [] },
      }))
    ),
  }
}

// Control state via these variables
let mockPlan: WeeklyPlan | null = null
let mockAllComponents: ComponentRecord[] = []
let mockProblems: PlanProblem[] = []
let mockRuleIssues: RuleIssue[] = []
let mockPaired: PairedSide[] = []
let mockStoppedEarly = false
let mockDroppedLocks = 0
let mockWeekStart = '2026-03-23'
let mockLookupLoaded = true
let mockNoParts = false
const mockDismissDroppedLocks = vi.fn()
const mockInitFromDB = vi.fn()
const mockGenerateFresh = vi.fn()
const mockRegenerate = vi.fn()
const mockMealPickerSheet = vi.fn<(props: unknown) => null>(() => null)

vi.mock('@/stores/plan-store', () => ({
  usePlanStore: vi.fn((selector) => {
    const state = {
      plan: mockPlan,
      problems: mockProblems,
      ruleIssues: mockRuleIssues,
      paired: mockPaired,
      stoppedEarly: mockStoppedEarly,
      hydrated: true,
      isGenerating: false,
      isReadOnly: false,
      currentWeekStart: mockWeekStart,
      problemsDismissed: false,
      locks: {},
      droppedLocks: mockDroppedLocks,
      dismissDroppedLocks: mockDismissDroppedLocks,
      initFromDB: mockInitFromDB,
      generateFresh: mockGenerateFresh,
      regenerate: mockRegenerate,
      setLock: vi.fn(),
      lockDay: vi.fn(),
      unlockDay: vi.fn(),
      dismissProblems: vi.fn(),
    }
    return selector(state)
  }),
}))

vi.mock('dexie-react-hooks', () => ({
  useLiveQuery: vi.fn(() => mockAllComponents),
}))

// The board reads dishes and parts from the shared lookup (and shares it with the picker).
vi.mock('@/components/library/LibraryLookup', () => ({
  useLibraryLookup: (): Partial<LibraryLookup> => ({
    dishes: mockLookupLoaded ? mockAllComponents : [], parts: mockLookupLoaded && !mockNoParts ? PARTS : [], tagGroups: [], rules: [], loaded: mockLookupLoaded,
  }),
  ShareLibraryLookup: ({ children }: { children: React.ReactNode }) => children,
}))

vi.mock('./MealPickerSheet', () => ({
  MealPickerSheet: (props: unknown) => {
    mockMealPickerSheet(props)
    return null
  },
}))

describe('PlanBoard', () => {
  beforeEach(() => {
    mockPlan = null
    mockAllComponents = [{ id: 1, name: 'Plain Rice' } as ComponentRecord]
    mockProblems = []
    mockRuleIssues = []
    mockPaired = []
    mockStoppedEarly = false
    mockDroppedLocks = 0
    mockWeekStart = '2026-03-23'
    mockLookupLoaded = true
    mockNoParts = false
    mockDismissDroppedLocks.mockClear()
    mockInitFromDB.mockClear()
    mockGenerateFresh.mockClear()
    mockMealPickerSheet.mockClear()
  })

  afterEach(() => {
    cleanup()
  })

  it('says the week was cut short only when the safety cap stopped the search', () => {
    const note = 'Planning took too long on this device, so this is the best week found in 10 seconds. Regenerate to try again.'
    mockPlan = buildFullPlan()
    render(<PlanBoard />)
    expect(screen.queryByText(note)).toBeNull()
    cleanup()
    mockStoppedEarly = true
    render(<PlanBoard />)
    expect(screen.getByText(note)).toBeTruthy()
  })

  it('labels the dismiss button "Dismiss notice" when only the stopped-early note shows', () => {
    mockPlan = buildFullPlan()
    mockStoppedEarly = true
    render(<PlanBoard />)
    expect(screen.getByLabelText('Dismiss notice')).toBeTruthy()
    expect(screen.queryByLabelText('Dismiss plan problems')).toBeNull()
  })

  it('renders empty state with "No plan yet" when plan is null', () => {
    mockPlan = null
    render(<PlanBoard />)
    expect(screen.getByText('No plan yet')).toBeTruthy()
    // "Generate Plan" appears in both the PlanActionBar and the empty state CTA
    const generateBtns = screen.getAllByText('Generate Plan')
    expect(generateBtns.length).toBeGreaterThanOrEqual(1)
  })

  it('with no parts says to add one, links to the library, and shows no plan or Generate button', () => {
    mockNoParts = true
    mockPlan = null
    render(<PlanBoard />)
    expect(screen.getByText('Add a part to start planning')).toBeTruthy()
    expect(screen.getByRole('link', { name: /library/i }).getAttribute('href')).toBe('/library')
    expect(screen.queryByText('No plan yet')).toBeNull()
    expect(screen.queryByText('Generate Plan')).toBeNull()
  })

  it('with no dishes says to add one, and offers no plan; a week planned before stays in view', () => {
    mockAllComponents = []
    render(<PlanBoard />)
    expect(screen.getByText('Add a dish to start planning')).toBeTruthy()
    expect(screen.getByRole('link', { name: /library/i }).getAttribute('href')).toBe('/library')
    expect(screen.queryByText('Generate Plan')).toBeNull()
    cleanup()
    mockPlan = buildFullPlan()
    render(<PlanBoard />)
    expect(screen.queryByText('Add a dish to start planning')).toBeNull()
    expect(screen.getAllByText('Breakfast').length).toBeGreaterThan(0)
  })

  it('with parts shows no add-a-part message', () => {
    mockPlan = null
    render(<PlanBoard />)
    expect(screen.queryByText('Add a part to start planning')).toBeNull()
    expect(screen.getByText('No plan yet')).toBeTruthy()
  })

  it('before the library has loaded shows no add-a-part message', () => {
    mockNoParts = true
    mockLookupLoaded = false
    render(<PlanBoard />)
    expect(screen.queryByText('Add a part to start planning')).toBeNull()
    expect(screen.getByText('Loading plan...')).toBeTruthy()
  })

  it('renders 7 day column headers when plan exists', () => {
    mockPlan = buildFullPlan()
    render(<PlanBoard />)
    // Each day abbreviation appears once in the header
    expect(screen.getAllByText('Mon').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('Tue').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('Wed').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('Thu').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('Fri').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('Sat').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('Sun').length).toBeGreaterThanOrEqual(1)
  })

  it('renders 3 meal slot row labels', () => {
    mockPlan = buildFullPlan()
    render(<PlanBoard />)
    // Slot labels appear as row labels in the grid
    expect(screen.getAllByText('Breakfast').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('Lunch').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('Dinner').length).toBeGreaterThanOrEqual(1)
  })

  it('renders 21 MealCell components for a full plan', () => {
    mockPlan = buildFullPlan()
    render(<PlanBoard />)
    // Verify the grid renders: 7 day headers + 3 slot labels = a full grid
    expect(screen.getAllByText('Mon').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('Breakfast').length).toBeGreaterThanOrEqual(1)
    // One lock per dish: 21 cells × 3 dishes (besides the 7 Lock Day buttons)
    expect(screen.getAllByRole('button', { name: /^Lock (?!Day$)/ }).length).toBe(63)
    // One row per part in every cell
    expect(screen.getAllByRole('group', { name: 'Dessert' }).length).toBe(21)
  })

  it('waits for the parts before showing the week, then shows a row per part', () => {
    mockPlan = buildFullPlan()
    mockLookupLoaded = false
    const { rerender } = render(<PlanBoard />)
    expect(screen.getByText('Loading plan...')).toBeTruthy()
    expect(screen.queryByRole('group', { name: 'Other' })).toBeNull()
    mockLookupLoaded = true
    rerender(<PlanBoard />)
    expect(screen.getAllByRole('group', { name: 'Base' }).length).toBe(21)
    expect(screen.queryByRole('group', { name: 'Other' })).toBeNull()
  })

  describe('the picker', () => {
    const rec = (id: number, name: string) => ({ id, name }) as unknown as ComponentRecord
    beforeEach(() => {
      mockPlan = { slots: [{ day: 'monday', meal_slot: 'lunch', parts: { 1: [101], 2: [102], 4: [104, 105] } }] }
      mockAllComponents = [rec(101, 'Plain Rice'), rec(102, 'Dal'), rec(104, 'Pickle'), rec(105, 'Papad')]
    })

    it.each([
      ['Plain Rice', 1, 101],
      ['Dal', 2, 102],
      ['Papad', 4, 105],
    ])('opens on %s to swap it in its part', (name, part, replacing) => {
      render(<PlanBoard />)
      fireEvent.click(screen.getByText(name))
      expect(mockMealPickerSheet).toHaveBeenLastCalledWith(expect.objectContaining({ day: 'monday', slot: 'lunch', part, replacing }))
    })

    it('opens from "Add" on Dessert to add a Dessert dish', () => {
      render(<PlanBoard />)
      fireEvent.click(screen.getAllByRole('button', { name: 'Add Dessert' })[0])
      expect(mockMealPickerSheet).toHaveBeenLastCalledWith(expect.objectContaining({ day: 'monday', slot: 'lunch', part: 5, replacing: undefined }))
    })
  })

  it('says once that locks were let go, until dismissed', () => {
    mockPlan = buildFullPlan()
    mockDroppedLocks = 2
    render(<PlanBoard />)
    expect(screen.getByText(/2 locked dishes were unlocked/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss lock notice' }))
    expect(mockDismissDroppedLocks).toHaveBeenCalled()
    cleanup()
    mockDroppedLocks = 0
    render(<PlanBoard />)
    expect(screen.queryByText(/locked dish/)).toBeNull()
  })

  it('explains broken rules in the banner and highlights the meal they are in', () => {
    mockPlan = { slots: [{ day: 'monday', meal_slot: 'lunch', parts: { 1: [101] } }] }
    mockAllComponents = [
      {
        id: 101,
        name: 'Plain Rice',
        part_id: 1, tags: {},
        category_id: 42,
        created_at: '2026-03-28T00:00:00.000Z',
      },
    ]
    mockProblems = [
      { level: 'hard', reason: 'Always include dishes with fish', message: 'Always include dishes with fish — Monday lunch', ruleId: 3, day: 'monday', meal: 'lunch' },
      { level: 'soft', reason: 'Vary dishes across the week', message: 'Vary dishes across the week — this week' },
    ]
    mockRuleIssues = [{ ruleId: 9, name: 'Old category rule', message: 'refers to base category #4, which no longer exists' }]

    render(<PlanBoard />)

    expect(screen.getByText('1 rule could not be met — see highlighted meals; 1 rule was skipped')).toBeTruthy()
    expect(screen.getAllByText('Always include dishes with fish — Monday lunch').length).toBeGreaterThan(0)
    // A problem from a stored rule links to that rule; one without a rule does not.
    expect(screen.getByRole('link', { name: 'Open rule' }).getAttribute('href')).toBe('/rules#rule-3')
    expect(screen.getByText('Skipped “Old category rule”: refers to base category #4, which no longer exists')).toBeTruthy()
    // Unmet preferences are not presented as problems.
    expect(screen.queryByText(/Vary dishes/)).toBeNull()
    // The reason is readable without hovering: it opens inline in the meal.
    const toggle = screen.getByRole('button', { name: /Rule broken/ })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByText('Always include dishes with fish')).toBeNull()
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('Always include dishes with fish')).toBeTruthy()
    expect(screen.getByText('Plain Rice')).toBeTruthy()
  })

  it('labels a paired side with its base in that cell only', () => {
    const rec = (id: number, name: string, type: 'base' | 'curry') =>
      ({ id, name, part_id: type === 'base' ? 1 : 2, tags: {}, created_at: '' }) as ComponentRecord
    mockAllComponents = [rec(1, 'Pongal', 'base'), rec(2, 'Sambar', 'curry'), rec(3, 'Rice', 'base')]
    mockPlan = {
      slots: [
        { day: 'monday', meal_slot: 'breakfast', parts: { 1: [1], 2: [2] } },
        { day: 'tuesday', meal_slot: 'breakfast', parts: { 1: [3], 2: [2] } },
      ],
    }
    mockPaired = [{ day: 'monday', meal: 'breakfast', component: 2, by: 1 }]
    render(<PlanBoard />)
    expect(screen.getAllByText('with Pongal').length).toBe(1)
    expect(screen.getAllByText('Sambar').length).toBe(2)
  })

  it('labels a paired extra beside that extra only', () => {
    const rec = (id: number, name: string) => ({ id, name }) as unknown as ComponentRecord
    mockAllComponents = [rec(1, 'Pongal'), rec(4, 'Vada'), rec(5, 'Chutney')]
    mockPlan = {
      slots: [{ day: 'monday', meal_slot: 'breakfast', parts: { 1: [1], 4: [4, 5] } }],
    }
    mockPaired = [{ day: 'monday', meal: 'breakfast', component: 4, by: 1 }]
    render(<PlanBoard />)
    expect(screen.getAllByText('with Pongal').length).toBe(1)
    expect(screen.getByText('with Pongal').parentElement?.textContent).toBe('Vadawith Pongal')
  })

  describe('on a phone, one day at a time', () => {
    const HIDDEN = 'max-md:hidden'
    /** The days whose meals a phone shows. */
    const shown = () => [...new Set(screen.getAllByRole('button', { name: /^Skip \w+ (breakfast|lunch|dinner)$/ })
      .filter((b) => !b.closest(`.${CSS.escape(HIDDEN)}`)).map((b) => b.getAttribute('aria-label')!.split(' ')[1]))]
    const pressed = () => screen.getAllByRole('button', { pressed: true }).map((b) => b.textContent)

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date(2026, 2, 26, 9, 0)) // Thursday of the week of 23 March
      mockPlan = buildFullPlan()
    })
    afterEach(() => { vi.useRealTimers() })

    it('opens on today, and shows the day picked', () => {
      render(<PlanBoard />)
      expect(shown()).toEqual(['Thursday'])
      expect(pressed()).toEqual(['Thu'])
      fireEvent.click(screen.getByRole('button', { name: 'Saturday' }))
      expect(shown()).toEqual(['Saturday'])
      expect(pressed()).toEqual(['Sat'])
      // Pressing the day already shown does not leave the board without one.
      fireEvent.click(screen.getByRole('button', { name: 'Saturday' }))
      expect(shown()).toEqual(['Saturday'])
    })

    it('marks today, and no day of another week', () => {
      const { rerender } = render(<PlanBoard />)
      expect(screen.getByText('Today').parentElement?.textContent).toContain('Thursday')
      mockWeekStart = '2026-03-30'
      rerender(<PlanBoard />)
      expect(screen.queryByText('Today')).toBeNull()
    })

    it('opens another week on its Monday, whatever was picked in this one', () => {
      const { rerender } = render(<PlanBoard />)
      fireEvent.click(screen.getByRole('button', { name: 'Saturday' }))
      mockWeekStart = '2026-03-30'
      rerender(<PlanBoard />)
      expect(shown()).toEqual(['Monday'])
    })

    it('marks a day with a broken rule, which may not be the one shown', () => {
      mockProblems = [{ level: 'hard', reason: 'No fish', message: 'No fish — Monday lunch', day: 'monday', meal: 'lunch' }]
      render(<PlanBoard />)
      expect(shown()).toEqual(['Thursday'])
      expect(screen.getByRole('button', { name: 'Monday, rule broken' })).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Tuesday' })).toBeTruthy()
    })
  })
})
