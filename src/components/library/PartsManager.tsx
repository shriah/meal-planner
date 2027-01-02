'use client';

import { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { addPart, deletePart, deleteRefusal, movePart, previewDeletePart, renamePart, setPartVaried } from '@/services/parts-edit';
import type { PartRecord } from '@/types/part';
import { useLibraryLookup } from './LibraryLookup';
import { RuleDecisions, useAskedRules, useDecisions } from './RuleDecision';
import { ErrorText } from '@/components/patterns/ErrorText';
import { ConfirmDelete } from '@/components/patterns/ConfirmDelete';
import { Panel } from '@/components/patterns/Panel';
import { SideSheetTemplate } from '@/components/templates/SideSheetTemplate';

/** A name being edited: what the user typed, and the name shown when they started (the baseline). */
type NameEdit = { value: string; baseline: string };

const VARIED_LABEL = 'Keep this part varied across the week';

/** `record` without the entry for `id`. */
function without<T>(record: Record<number, T>, id: number): Record<number, T> {
  const rest = { ...record };
  delete rest[id];
  return rest;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'Could not save the part. Try again.');

function PlaceholderRows() {
  return (
    <div className="space-y-2" aria-label="Part placeholders">
      {[0, 1, 2, 3].map((index) => (
        <div key={index} className="h-12 rounded-md border border-dashed border-border bg-muted/40" />
      ))}
    </div>
  );
}

/** The meal's parts: rename, reorder, keep varied, add and delete. Every change is saved as it is made. */
export function PartsManager() {
  const lookup = useLibraryLookup();
  const [open, setOpen] = useState(false);
  // Edits stay absent until the user types; the stored name is read live otherwise.
  const [edits, setEditsState] = useState<Record<number, NameEdit>>({});
  // The latest edits, for a blur that comes after Escape or closing in the same event.
  const editsRef = useRef(edits);
  const setEdits = (next: (current: Record<number, NameEdit>) => Record<number, NameEdit>) => {
    editsRef.current = next(editsRef.current);
    setEditsState(editsRef.current);
  };
  const [errors, setErrors] = useState<Record<number, string>>({});
  const [draft, setDraft] = useState('');
  const [draftError, setDraftError] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  // Rules the open delete would leave unable to work, and what to do with each (delete unless chosen otherwise).
  const asked = useAskedRules(deleteId === null ? null : () => previewDeletePart(deleteId), [deleteId]);
  const [decisions, decide] = useDecisions(deleteId);

  const parts = lookup.parts;
  const dishCount = (partId: number) => lookup.dishes.filter((d) => d.part_id === partId).length;

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) {
      setEdits(() => ({}));
      setErrors({});
      setDraft('');
      setDraftError(null);
      setDeleteId(null);
    }
  }

  const setError = (id: number, message: string | null) =>
    setErrors((current) => (message === null ? without(current, id) : { ...current, [id]: message }));

  const clearEdit = (id: number) =>
    setEdits((current) => without(current, id));

  /** Runs a service call for one part; a refused edit shows its message beside that part. */
  async function run(id: number, call: () => Promise<void>): Promise<boolean> {
    setSaving(true);
    try {
      await call();
      setError(id, null);
      return true;
    } catch (error) {
      setError(id, messageOf(error));
      return false;
    } finally {
      setSaving(false);
    }
  }

  /** Saves a name on blur, and only when it differs from the one shown when the edit began. */
  async function commitName(part: PartRecord) {
    const edit = editsRef.current[part.id];
    if (!edit) return;
    const name = edit.value.trim();
    if (name === edit.baseline) {
      clearEdit(part.id);
      setError(part.id, null);
      return;
    }
    // A refused name stays in the box, beside its message, for the user to fix.
    if (await run(part.id, () => renamePart(part.id, name))) clearEdit(part.id);
  }

  async function handleAddPart() {
    if (!draft.trim() || saving) return;
    setSaving(true);
    try {
      await addPart(draft);
      setDraft('');
      setDraftError(null);
    } catch (error) {
      setDraftError(messageOf(error));
    } finally {
      setSaving(false);
    }
  }

  function renderPartRow(part: PartRecord, index: number) {
    const edit = edits[part.id];
    const error = errors[part.id];
    // Rows show only once the lookup has loaded, so the dish count is never read from an empty placeholder.
    const refusal = deleteRefusal(dishCount(part.id));
    const isDeleting = deleteId === part.id;

    return (
      <div key={part.id} className="space-y-2">
        <Panel
          className="flex flex-wrap items-center gap-2 px-3 py-2"
          role="listitem"
          aria-label={part.name}
        >
          <Input
            aria-label={`Name of ${part.name}`}
            className="min-w-32 flex-1"
            value={edit?.value ?? part.name}
            onChange={(event) => {
              const value = event.target.value;
              setEdits((current) => ({ ...current, [part.id]: { value, baseline: current[part.id]?.baseline ?? part.name } }));
            }}
            onBlur={() => void commitName(part)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                // Saving happens once, on blur.
                event.currentTarget.blur();
              }
              if (event.key === 'Escape') {
                clearEdit(part.id);
                setError(part.id, null);
              }
            }}
          />
          <div className="flex shrink-0 items-center gap-1">
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label={`Move ${part.name} up`}
              disabled={index === 0 || saving}
              onClick={() => void run(part.id, () => movePart(part.id, index - 1))}
            >
              <ArrowUp className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label={`Move ${part.name} down`}
              disabled={index === parts.length - 1 || saving}
              onClick={() => void run(part.id, () => movePart(part.id, index + 1))}
            >
              <ArrowDown className="h-4 w-4" />
            </Button>
            {/* The title sits on a wrapper too: a disabled button shows no tooltip in the browser. */}
            <span title={refusal}>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label={`Delete ${part.name}`}
                title={refusal}
                disabled={refusal !== undefined || saving}
                onClick={() => setDeleteId((current) => (current === part.id ? null : part.id))}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </span>
          </div>
          <label className="flex w-full items-center gap-2 text-xs">
            <Switch
              checked={part.varied}
              aria-label={VARIED_LABEL}
              disabled={saving}
              onCheckedChange={(varied) => void run(part.id, () => setPartVaried(part.id, varied))}
            />
            <span aria-hidden>{VARIED_LABEL}</span>
          </label>
          <ErrorText className="w-full">{error}</ErrorText>
        </Panel>
        {isDeleting && (
          <ConfirmDelete
            question={`Delete “${part.name}”? Its categories are deleted with it.`}
            confirmLabel={`Delete part ${part.name}`}
            keep="Keep Part"
            onConfirm={() => void run(part.id, async () => { await deletePart(part.id, decisions) }).then((ok) => ok && setDeleteId(null))}
            onKeep={() => setDeleteId(null)}
            confirmDisabled={saving || asked.rules === undefined}
            error={asked.error}
          >
            <RuleDecisions rules={asked.rules} decisions={decisions} onChange={decide} />
          </ConfirmDelete>
        )}
      </div>
    );
  }

  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        Manage Parts
      </Button>
      <SideSheetTemplate
        open={open}
        onOpenChange={handleOpenChange}
        title="Manage Parts"
        description="A meal is made of parts, in this order. Rename, reorder or add parts; each change is saved as you make it."
      >
        {lookup.loaded ? (
          <div className="space-y-2" role="list">
            {parts.map(renderPartRow)}
          </div>
        ) : (
          <PlaceholderRows />
        )}
        <div className="space-y-2 rounded-md border border-dashed border-border px-3 py-3">
          <div className="flex gap-2">
            <Input
              aria-label="New part name"
              placeholder="New part name"
              value={draft}
              onChange={(event) => {
                setDraft(event.target.value);
                setDraftError(null);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void handleAddPart();
                }
              }}
            />
            <Button type="button" onClick={() => void handleAddPart()} disabled={!draft.trim() || saving || !lookup.loaded}>
              Add Part
            </Button>
          </div>
          <ErrorText>{draftError}</ErrorText>
        </div>
      </SideSheetTemplate>
    </>
  );
}
