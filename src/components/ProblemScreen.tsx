/** A full-page message that says what went wrong and offers a way on. */
export function ProblemScreen({ title, children, actions }: {
  title: string
  children: React.ReactNode
  actions?: React.ReactNode
}) {
  return (
    <div className="mx-auto flex max-w-md flex-col gap-4 px-4 py-16" role="alert">
      <h1 className="text-xl font-semibold font-heading">{title}</h1>
      <div className="space-y-2 text-sm text-muted-foreground">{children}</div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}
