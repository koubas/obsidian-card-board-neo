import { expect, test } from 'vitest';
import { defaultSettings, newBoard } from '../src/settings';
import { pageSize, updateView, type ViewModel } from '../src/view-model';

const names = defaultSettings().globalSettings.defaultColumnNames;
const dates = newBoard('dates', 'Dates', 'date', names);
const tags = newBoard('tags', 'Tags', 'tag', names);
const boards = [dates, tags];
const empty: ViewModel = { limits: new Map() };

test('restores a valid board per leaf and asks Obsidian to persist a user selection only', () => {
    const restored = updateView(empty, { type: 'ViewRestored', state: { boardId: 'tags' } }, boards);
    expect(restored.board).toBe(tags);
    expect(restored.saveLayout).toBe(false);
    const selected = updateView(restored.model, { type: 'BoardSelected', boardId: 'dates' }, boards);
    expect(selected.board).toBe(dates);
    expect(selected.saveLayout).toBe(true);
    expect(restored.model.boardId).toBe('tags');
    expect(updateView(selected.model, { type: 'Refresh' }, [tags, dates]).board).toBe(dates);
});

test('a malformed workspace state cannot replace the selection; a removed board falls back to the first', () => {
    const current = { ...empty, boardId: 'tags' };
    for (const state of [null, [], { boardId: false }, { boardId: '../other' }]) {
        expect(updateView(current, { type: 'ViewRestored', state }, boards).board).toBe(tags);
    }
    const removed = updateView(current, { type: 'Refresh' }, [dates]);
    expect(removed.model.boardId).toBe('dates');
    expect(removed.saveLayout).toBe(false);
    expect(updateView(removed.model, { type: 'Refresh' }, []).board).toBeUndefined();
});

test('loading more cards in one column survives redraws and resets when switching boards', () => {
    const first = updateView(empty, { type: 'Refresh' }, boards);
    const more = updateView(first.model, { type: 'MoreRequested', column: 'Today' }, boards);
    expect(first.model.limits.size).toBe(0);
    expect(more.model.limits.get('Today')).toBe(2 * pageSize);
    expect(updateView(more.model, { type: 'Refresh' }, boards).model.limits).toBe(more.model.limits);
    const next = updateView(more.model, { type: 'BoardSelected', boardId: tags.id }, boards);
    expect(next.model.limits.size).toBe(0);
    expect(next.reset).toBe(true);
});
