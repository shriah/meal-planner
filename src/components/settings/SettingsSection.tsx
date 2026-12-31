/** One titled block of the settings page. Each feature brings its own section component and puts it on the page. */
export function SettingsSection({ id, title, children }: {
  /** Links reach the section by it: `/settings#backup`. */
  id: string
  title: string
  children: React.ReactNode
}) {
  return (
    <section aria-labelledby={id} className="space-y-3 text-sm">
      <h2 id={id} className="scroll-mt-4 text-lg font-semibold font-heading">{title}</h2>
      {children}
    </section>
  )
}
