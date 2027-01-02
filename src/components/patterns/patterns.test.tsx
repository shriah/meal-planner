/** @vitest-environment happy-dom */

import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Trash2 } from 'lucide-react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ConfirmDelete } from './ConfirmDelete'
import { ErrorText } from './ErrorText'
import { IconAction } from './IconAction'
import { Notice } from './Notice'
import { Panel } from './Panel'
import { Section } from './Section'

afterEach(cleanup)

describe('patterns', () => {
  it('ErrorText draws nothing without a message, and announces one', () => {
    const { rerender } = render(<ErrorText>{undefined}</ErrorText>)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    rerender(<ErrorText>Name is taken</ErrorText>)
    expect(screen.getByRole('alert')).toHaveTextContent('Name is taken')
  })

  it('Notice is announced and can be put away, only where asked', async () => {
    const onDismiss = vi.fn()
    const { rerender } = render(<Notice variant="warning" dismiss={{ label: 'Dismiss it', onDismiss }}>Look</Notice>)
    expect(screen.getByRole('status')).toHaveTextContent('Look')
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss it' }))
    expect(onDismiss).toHaveBeenCalledOnce()
    rerender(<Notice variant="info" announced={false}>Look</Notice>)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('ConfirmDelete deletes or keeps, and not before it may', async () => {
    const onConfirm = vi.fn()
    const onKeep = vi.fn()
    const props = { question: 'Delete Dal?', confirmLabel: 'Delete Dal', keep: 'Keep Dal', onConfirm, onKeep }
    const { rerender } = render(<ConfirmDelete {...props} confirmDisabled />)
    expect(screen.getByRole('button', { name: 'Delete Dal' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Keep Dal' }))
    expect(onKeep).toHaveBeenCalledOnce()
    rerender(<ConfirmDelete {...props} />)
    await userEvent.click(screen.getByRole('button', { name: 'Delete Dal' }))
    expect(onConfirm).toHaveBeenCalledOnce()
  })

  it('Section is named by its title, and keeps the id a link uses', () => {
    render(<><Section title="Backup" id="backup">a</Section><Section title="Fruit">b</Section></>)
    expect(screen.getByRole('region', { name: 'Backup' })).toHaveTextContent('a')
    expect(screen.getByRole('heading', { name: 'Backup' })).toHaveAttribute('id', 'backup')
    expect(screen.getByRole('region', { name: 'Fruit' })).toHaveTextContent('b')
  })

  it('Panel draws itself as its child', () => {
    render(<Panel divided asChild><ul><li>Dal</li></ul></Panel>)
    expect(screen.getByRole('list')).toHaveClass('bg-card', 'divide-y')
  })

  it('IconAction says what it does', async () => {
    const onClick = vi.fn()
    render(<IconAction icon={Trash2} label="Delete Dal" onClick={onClick} />)
    await userEvent.click(screen.getByRole('button', { name: 'Delete Dal' }))
    expect(onClick).toHaveBeenCalledOnce()
  })
})
