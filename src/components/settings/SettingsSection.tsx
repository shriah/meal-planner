import { useId } from 'react'

/** One titled block of the settings page. Each feature brings its own section component and puts it on the page. */
export function SettingsSection({ title, children }: { title: string; children: React.ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="space-y-3 text-sm">
      <h2 id={id} className="text-lg font-semibold font-heading">{title}</h2>
      {children}
    </section>
  )
}
