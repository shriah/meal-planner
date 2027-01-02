'use client';

import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  addCategory,
  deleteCategory,
  getAllCategories,
  previewDeleteCategory,
  renameCategory,
} from '@/services/category-db';
import { getParts } from '@/services/parts-db';
import type { CategoryRecord } from '@/types/category';
import { RuleDecisions, useAskedRules, useDecisions } from './RuleDecision';
import { ErrorText } from '@/components/patterns/ErrorText';
import { ConfirmDelete } from '@/components/patterns/ConfirmDelete';
import { Panel } from '@/components/patterns/Panel';
import { SideSheetTemplate } from '@/components/templates/SideSheetTemplate';
import { EmptyState } from '@/components/patterns/EmptyState';
import { Section } from '@/components/patterns/Section';

type DraftState = {
  partId: number;
  name: string;
};

type RenameState = {
  id: number;
  partId: number;
  originalName: string;
  name: string;
};

function normalizeName(value: string) {
  return value.trim().toLocaleLowerCase();
}

function isUniqueName(categories: CategoryRecord[] | undefined, value: string, excludeId?: number) {
  const normalized = normalizeName(value);
  if (!normalized) {
    return false;
  }

  return !(categories ?? []).some((category) =>
    category.id !== excludeId && normalizeName(category.name) === normalized,
  );
}

function PlaceholderRows() {
  return (
    <div className="space-y-2" aria-label="Category placeholders">
      {[0, 1, 2].map((index) => (
        <div
          key={index}
          className="h-12 rounded-md border border-dashed border-border bg-muted/40"
        />
      ))}
    </div>
  );
}

export function CategoryManager() {
  const [open, setOpen] = useState(false);
  const [pickedPart, setPickedPart] = useState<number | null>(null);
  const [draft, setDraft] = useState<DraftState | null>(null);
  const [renameState, setRenameState] = useState<RenameState | null>(null);
  const [deleteId, setDeleteId] = useState<number | null>(null);
  // Rules the open delete would leave unable to work, and what to do with each (delete unless chosen otherwise).
  const asked = useAskedRules(deleteId === null ? null : () => previewDeleteCategory(deleteId), [deleteId]);
  const [decisions, decide] = useDecisions(deleteId);
  const [saving, setSaving] = useState(false);

  const parts = useLiveQuery(getParts, [], undefined);
  const allCategories = useLiveQuery(getAllCategories, [], undefined);
  // The categories of one part, by name; undefined until loaded.
  const categoriesOf = (partId: number) => allCategories?.filter((c) => c.part_id === partId);
  // A part that is gone (deleted) or none picked yet shows the first part.
  const activePart = parts?.some((p) => p.id === pickedPart) ? pickedPart! : parts?.[0]?.id;
  const activeCategories = activePart === undefined ? undefined : categoriesOf(activePart);

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) {
      setPickedPart(null);
      setDraft(null);
      setRenameState(null);
      setDeleteId(null);
    }
  }

  const draftIsActive = draft !== null && draft.partId === activePart;
  const draftIsValid = draftIsActive && isUniqueName(activeCategories, draft.name);
  const renameIsValid = renameState !== null && renameState.partId === activePart
    && isUniqueName(activeCategories, renameState.name, renameState.id);

  async function handleAddCategory() {
    if (!draft || !draftIsValid || saving) {
      return;
    }

    setSaving(true);
    try {
      await addCategory({ part_id: draft.partId, name: draft.name.trim() });
      setDraft({ partId: draft.partId, name: '' });
    } catch {
      toast.error('Could not save category changes. Check the name and try again.');
    } finally {
      setSaving(false);
    }
  }

  async function handleRenameCategory() {
    if (!renameState || !renameIsValid || saving) {
      return;
    }

    // A name left as shown is not written.
    const name = renameState.name.trim();
    if (name === renameState.originalName) {
      setRenameState(null);
      return;
    }

    setSaving(true);
    try {
      await renameCategory(renameState.id, name);
      setRenameState(null);
    } catch {
      toast.error('Could not save category changes. Check the name and try again.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteCategory(id: number) {
    const category = (activeCategories ?? []).find((item) => item.id === id);
    if (!category || saving) {
      return;
    }

    setSaving(true);
    try {
      await deleteCategory(id, decisions);
      setDeleteId(null);
    } catch {
      toast.error('Could not save category changes. Check the name and try again.');
    } finally {
      setSaving(false);
    }
  }

  function renderCategoryRow(category: CategoryRecord) {
    const isRenaming = renameState !== null && renameState.id === category.id;
    const isDeleting = deleteId === category.id;
    const renameError = isRenaming && !renameIsValid;

    return (
      <div key={category.id} className="space-y-2">
        <Panel
          className="flex min-h-[48px] items-center gap-3 px-3 py-2"
          role="listitem"
          aria-label={category.name}
        >
          {isRenaming ? (
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <Input
                aria-label={`Rename ${category.name}`}
                autoFocus
                value={renameState.name}
                onChange={(event) =>
                  setRenameState((current) => current ? { ...current, name: event.target.value } : current)
                }
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    setRenameState(null);
                  }
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void handleRenameCategory();
                  }
                }}
              />
              {renameError && (
                <ErrorText>Enter a unique category name.</ErrorText>
              )}
            </div>
          ) : (
            <span className="min-w-0 flex-1 text-sm">{category.name}</span>
          )}
          <div className="flex shrink-0 items-center gap-2">
            {isRenaming ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void handleRenameCategory()}
                  disabled={!renameIsValid || saving}
                >
                  Save Name
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setRenameState(null)}
                >
                  Stop Renaming
                </Button>
              </>
            ) : (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setDraft(null);
                    setDeleteId(null);
                    setRenameState({
                      id: category.id,
                      // The listed categories are those of the open part.
                      partId: activePart!,
                      originalName: category.name,
                      name: category.name,
                    });
                  }}
                >
                  Rename Category
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setRenameState(null);
                    setDeleteId((current) => current === category.id ? null : category.id);
                  }}
                >
                  Delete Category
                </Button>
              </>
            )}
          </div>
        </Panel>
        {isDeleting && (
          <ConfirmDelete
            question={`Delete category: Delete “${category.name}”? Components and rules that use it will be cleaned up automatically.`}
            confirmLabel={`Delete ${category.name} cleanup is automatic`}
            keep="Keep Category"
            onConfirm={() => void handleDeleteCategory(category.id)}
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
        Manage Categories
      </Button>
      <SideSheetTemplate
        open={open}
        onOpenChange={handleOpenChange}
        title="Manage Categories"
        description="Add, rename, or delete the categories of each part without leaving the Library page."
      >
        {parts === undefined || activePart === undefined ? (
          <PlaceholderRows />
        ) : (
        <Tabs
          value={String(activePart)}
          onValueChange={(value) => {
            setPickedPart(Number(value));
            setDraft(null);
            setRenameState(null);
            setDeleteId(null);
          }}
        >
          <TabsList className="h-auto flex-wrap">
            {parts.map((part) => (
              <TabsTrigger key={part.id} value={String(part.id)}>{part.name}</TabsTrigger>
            ))}
          </TabsList>
          {parts.map((part) => {
            const categories = categoriesOf(part.id);
            const kindDraft = draft?.partId === part.id ? draft : null;
            const invalidDraft = kindDraft && !isUniqueName(categories, kindDraft.name);
            const isLoading = categories === undefined;
            const isEmpty = (categories ?? []).length === 0 && !kindDraft;

            return (
              <TabsContent key={part.id} value={String(part.id)} className="mt-4 min-h-0 flex-1">
                <Section title={`${part.name} categories`} description="Group the dishes of this part for links, rules and planning.">
                  <div className="space-y-3">
                    {kindDraft ? (
                      <div className="rounded-md border border-border px-3 py-3">
                        <div className="space-y-2">
                          <Input
                            aria-label={`New ${part.name} category name`}
                            autoFocus
                            value={kindDraft.name}
                            onChange={(event) =>
                              setDraft({ partId: part.id, name: event.target.value })
                            }
                            onKeyDown={(event) => {
                              if (event.key === 'Escape') {
                                setDraft(null);
                              }
                              if (event.key === 'Enter') {
                                event.preventDefault();
                                void handleAddCategory();
                              }
                            }}
                          />
                          {invalidDraft && (
                            <ErrorText>Enter a unique category name.</ErrorText>
                          )}
                          <div className="flex gap-2">
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => void handleAddCategory()}
                              disabled={!draftIsValid || saving}
                            >
                              Add Category
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => setDraft(null)}
                            >
                              Discard Draft Category
                            </Button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <Button
                        type="button"
                        onClick={() => {
                          setRenameState(null);
                          setDeleteId(null);
                          setDraft({ partId: part.id, name: '' });
                        }}
                      >
                        Add Category
                      </Button>
                    )}

                    {isLoading ? (
                      <PlaceholderRows />
                    ) : isEmpty ? (
                      <EmptyState title="No categories yet">
                        Add a category to make it available in components, rules, and generator matching.
                      </EmptyState>
                    ) : (
                      <div className="max-h-[28rem] space-y-2 overflow-y-auto" role="list">
                        {(categories ?? []).map(renderCategoryRow)}
                      </div>
                    )}
                  </div>
                </Section>
              </TabsContent>
            );
          })}
        </Tabs>
        )}
      </SideSheetTemplate>
    </>
  );
}
