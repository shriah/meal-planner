'use client';

import { useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import {
  addTagGroup,
  addTagValue,
  deleteTagGroup,
  deleteTagValue,
  previewDeleteTagGroup,
  previewDeleteTagValue,
  renameTagGroup,
  renameTagValue,
  setTagGroupMultiple,
} from '@/services/tag-groups-db';
import type { TagGroupRecord } from '@/types/tags';
import { useLibraryLookup } from './LibraryLookup';
import { RuleDecisions, type AskedRule, type Decisions } from './RuleDecision';

/** A name being edited: what the user typed, the name shown when they started (the baseline), and the last name a save refused. */
type NameEdit = { value: string; baseline: string; refused?: string };

const MULTIPLE_LABEL = 'A dish can have several';

const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'Could not save. Try again.');
const groupKey = (groupId: number) => `g${groupId}`;
const valueKey = (groupId: number, valueId: number) => `g${groupId}v${valueId}`;
const draftKey = (groupId: number) => `g${groupId}new`;

function without<T>(record: Record<string, T>, key: string): Record<string, T> {
  const rest = { ...record };
  delete rest[key];
  return rest;
}

function Switch({ checked, label, disabled, onClick }: { checked: boolean; label: string; disabled?: boolean; onClick: () => void }) {
  return (
    <label className="flex items-center gap-2 text-xs">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
        className={cn(
          'relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors disabled:opacity-50',
          checked ? 'bg-primary' : 'bg-input',
        )}
      >
        <span
          className={cn(
            'pointer-events-none inline-block size-4 rounded-full bg-background shadow transition-transform',
            checked ? 'translate-x-4' : 'translate-x-0',
          )}
        />
      </button>
      <span aria-hidden>{label}</span>
    </label>
  );
}

/**
 * What a delete is waiting on: the thing to delete, how many dishes would lose it, the rules it would leave unable to
 * work (each is deleted unless `decisions` says otherwise), and the delete itself.
 */
type Pending = {
  key: string; label: string; dishes: number; decisions: Decisions;
  /** Undefined while the rules are being read; the delete waits for them. */
  asked: AskedRule[] | undefined;
  /** Set when the rules could not be read; the delete then stays unavailable. */
  error?: string;
  run: (decisions: Decisions) => Promise<void>;
};
/** What a delete button hands over; the rules it would ask about are read when it is pressed. */
type DeleteRequest = Pick<Pending, 'key' | 'label' | 'dishes' | 'run'> & { preview: () => Promise<AskedRule[]> };

/** The sheet's content. Mounted only while the sheet is open, so the library is not read while it is closed. */
function TagGroupsContent() {
  const lookup = useLibraryLookup();
  const [edits, setEditsState] = useState<Record<string, NameEdit>>({});
  // The latest edits, for a blur that comes after Escape or closing in the same event.
  const editsRef = useRef(edits);
  const setEdits = (next: (current: Record<string, NameEdit>) => Record<string, NameEdit>) => {
    editsRef.current = next(editsRef.current);
    setEditsState(editsRef.current);
  };
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [newGroup, setNewGroup] = useState('');
  const [newMultiple, setNewMultiple] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);

  const setError = (key: string, message: string | null) =>
    setErrors((current) => (message === null ? without(current, key) : { ...current, [key]: message }));
  const clearEdit = (key: string) => setEdits((current) => without(current, key));

  /** Runs a service call whose refusal shows under `errorKey`. Only that row's own controls wait for it. */
  async function run(busyKey: string, errorKey: string, call: () => Promise<unknown>): Promise<boolean> {
    setBusy((current) => ({ ...current, [busyKey]: true }));
    try {
      await call();
      setError(errorKey, null);
      return true;
    } catch (error) {
      setError(errorKey, messageOf(error));
      return false;
    } finally {
      setBusy((current) => without(current, busyKey));
    }
  }

  /** Saves a name on blur, only when it differs from the name shown when the edit began, and not again once refused. */
  async function commitName(key: string, save: (name: string) => Promise<unknown>) {
    const edit = editsRef.current[key];
    if (!edit) return;
    const name = edit.value.trim();
    if (name === edit.baseline) {
      clearEdit(key);
      setError(key, null);
      return;
    }
    // The same refused name is not sent again on every blur; typing something else sends it.
    if (edit.refused === name) return;
    if (await run(key, key, () => save(name))) clearEdit(key);
    else setEdits((current) => (current[key] ? { ...current, [key]: { ...current[key], refused: name } } : current));
  }

  function nameInput(key: string, shown: string, label: string, save: (name: string) => Promise<unknown>) {
    return (
      <Input
        aria-label={label}
        className="min-w-32 flex-1"
        value={edits[key]?.value ?? shown}
        onChange={(event) => {
          const value = event.target.value;
          setEdits((current) => ({ ...current, [key]: { ...current[key], value, baseline: current[key]?.baseline ?? shown } }));
        }}
        onBlur={() => void commitName(key, save)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            // Saving happens once, on blur.
            event.currentTarget.blur();
          }
          if (event.key === 'Escape') {
            clearEdit(key);
            setError(key, null);
          }
        }}
      />
    );
  }

  const heldBy = (groupId: number, valueId?: number) =>
    lookup.dishes.filter((d) => {
      const held = d.tags?.[groupId] ?? [];
      return valueId === undefined ? held.length > 0 : held.includes(valueId);
    }).length;

  /**
   * A value dishes hold asks first, at once, and the rules it would break fill in when read. A value no dish holds is deleted
   * as soon as the rules are read and none needs a decision. A failed read keeps the delete unavailable.
   */
  async function requestDelete({ preview, ...request }: DeleteRequest) {
    if (pending?.key === request.key) {
      setPending(null);
      return;
    }
    const waiting: Pending = { ...request, asked: undefined, decisions: {} };
    const holds = request.dishes > 0;
    if (holds) setPending(waiting);
    const settle = (change: Partial<Pending>) =>
      setPending((current) => (holds ? (current?.key === request.key ? { ...current, ...change } : current) : { ...waiting, ...change }));
    try {
      const asked = await preview();
      if (!holds && asked.length === 0) void run(request.key, request.key, () => request.run({}));
      else settle({ asked });
    } catch {
      settle({ error: 'Could not check which rules this affects. Close this and try again.' });
    }
  }

  async function handleAddValue(group: TagGroupRecord) {
    const key = draftKey(group.id);
    const name = drafts[key] ?? '';
    if (!name.trim() || busy[key]) return;
    if (await run(key, key, () => addTagValue(group.id, name))) setDrafts((current) => without(current, key));
  }

  async function handleAddGroup() {
    if (!newGroup.trim() || busy.newGroup) return;
    if (await run('newGroup', 'newGroup', () => addTagGroup({ name: newGroup, multiple: newMultiple }))) {
      setNewGroup('');
      setNewMultiple(false);
    }
  }

  function renderValue(group: TagGroupRecord, value: TagGroupRecord['values'][number]) {
    const key = valueKey(group.id, value.id);
    const remove = async (decisions: Decisions) => { await deleteTagValue(group.id, value.id, decisions) };
    return (
      <div key={value.id} className="space-y-1">
        <div className="flex items-center gap-2" role="listitem" aria-label={`${group.name}: ${value.name}`}>
          {nameInput(key, value.name, `Name of ${group.name} value ${value.name}`, (name) => renameTagValue(group.id, value.id, name))}
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label={`Delete ${group.name} value ${value.name}`}
            disabled={busy[key]}
            onClick={() => void requestDelete({ key, label: value.name, dishes: heldBy(group.id, value.id), run: remove, preview: () => previewDeleteTagValue(group.id, value.id) })}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
        {errors[key] && <p className="text-xs text-destructive" role="alert">{errors[key]}</p>}
        {pending?.key === key && renderConfirm(pending)}
      </div>
    );
  }

  function renderConfirm(next: Pending) {
    const decide = (ruleId: number, decision: Decisions[number]) =>
      setPending((current) => (current ? { ...current, decisions: { ...current.decisions, [ruleId]: decision } } : current));
    return (
      <div className="space-y-2">
        <Alert variant="destructive" className="flex items-center justify-between gap-2">
          <span className="text-xs">
            {next.dishes > 0
              ? `Remove from ${next.dishes} ${next.dishes === 1 ? 'dish' : 'dishes'}? “${next.label}” is taken off ${next.dishes === 1 ? 'it' : 'them'}.`
              : `Delete “${next.label}”?`}
          </span>
          <div className="flex shrink-0 gap-2">
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={busy[next.key] || next.asked === undefined}
              aria-label={`Remove ${next.label}`}
              onClick={() => void run(next.key, next.key, () => next.run(next.decisions)).then((ok) => ok && setPending(null))}
            >
              Remove
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setPending(null)}>
              Keep {next.label}
            </Button>
          </div>
        </Alert>
        {next.error && <p className="text-xs text-destructive" role="alert">{next.error}</p>}
        <RuleDecisions rules={next.asked} decisions={next.decisions} onChange={decide} />
      </div>
    );
  }

  function renderGroup(group: TagGroupRecord) {
    const key = groupKey(group.id);
    const dKey = draftKey(group.id);
    const multipleKey = `${key}multiple`;
    return (
      <section key={group.id} className="space-y-3 rounded-md border border-border px-3 py-3" role="group" aria-label={group.name}>
        <div className="flex items-center gap-2">
          {nameInput(key, group.name, `Name of ${group.name}`, (name) => renameTagGroup(group.id, name))}
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label={`Delete ${group.name}`}
            disabled={busy[key]}
            onClick={() => void requestDelete({ key, label: group.name, dishes: heldBy(group.id), run: async (decisions) => { await deleteTagGroup(group.id, decisions) }, preview: () => previewDeleteTagGroup(group.id) })}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
        {errors[key] && <p className="text-xs text-destructive" role="alert">{errors[key]}</p>}
        {pending?.key === key && renderConfirm(pending)}
        <Switch
          checked={group.multiple}
          label={MULTIPLE_LABEL}
          disabled={busy[multipleKey]}
          onClick={() => void run(multipleKey, multipleKey, () => setTagGroupMultiple(group.id, !group.multiple))}
        />
        {errors[multipleKey] && <p className="text-xs text-destructive" role="alert">{errors[multipleKey]}</p>}
        <div className="space-y-2 pl-2" role="list" aria-label={`Values of ${group.name}`}>
          {group.values.map((value) => renderValue(group, value))}
        </div>
        <div className="flex gap-2">
          <Input
            aria-label={`New value for ${group.name}`}
            placeholder="New value"
            value={drafts[dKey] ?? ''}
            onChange={(event) => {
              setDrafts((current) => ({ ...current, [dKey]: event.target.value }));
              setError(dKey, null);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void handleAddValue(group);
              }
            }}
          />
          <Button type="button" variant="outline" disabled={!(drafts[dKey] ?? '').trim() || busy[dKey]} onClick={() => void handleAddValue(group)}>
            Add Value
          </Button>
        </div>
        {errors[dKey] && <p className="text-xs text-destructive" role="alert">{errors[dKey]}</p>}
      </section>
    );
  }

  if (!lookup.loaded) {
    return (
      <div className="space-y-2" aria-label="Tag group placeholders">
        {[0, 1, 2].map((index) => (
          <div key={index} className="h-24 rounded-md border border-dashed border-border bg-muted/40" />
        ))}
      </div>
    );
  }

  return (
    <>
      <div className="space-y-3">{lookup.tagGroups.map(renderGroup)}</div>
      <div className="space-y-2 rounded-md border border-dashed border-border px-3 py-3">
        <div className="flex gap-2">
          <Input
            aria-label="New tag group name"
            placeholder="New tag group name"
            value={newGroup}
            onChange={(event) => {
              setNewGroup(event.target.value);
              setError('newGroup', null);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void handleAddGroup();
              }
            }}
          />
          <Button type="button" onClick={() => void handleAddGroup()} disabled={!newGroup.trim() || busy.newGroup}>
            Add Tag Group
          </Button>
        </div>
        <Switch checked={newMultiple} label={`New group: ${MULTIPLE_LABEL}`} onClick={() => setNewMultiple((current) => !current)} />
        {errors.newGroup && <p className="text-xs text-destructive" role="alert">{errors.newGroup}</p>}
      </div>
    </>
  );
}

/** The tag groups and their values: rename, several-or-one, add and delete. Every change is saved as it is made. */
export function TagGroupsManager() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        Manage Tag Groups
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="sm:max-w-xl">
          <SheetHeader>
            <SheetTitle>Manage Tag Groups</SheetTitle>
            <SheetDescription>
              Tags describe dishes. Rename groups and values, or add your own; each change is saved as you make it.
            </SheetDescription>
          </SheetHeader>
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-6 pb-6">
            <Separator />
            {open && <TagGroupsContent />}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
