import { WeekNavigator } from '@/components/plan/WeekNavigator'
import { Separator } from '@/components/ui/separator'
import { PageTemplate, type PageTemplateProps } from './PageTemplate'

/** A page about one week, which can be changed at the top. */
export function WeekPageTemplate(props: Omit<PageTemplateProps, 'above'>) {
  return <PageTemplate {...props} above={<><WeekNavigator /><Separator className="mb-4" /></>} />
}
