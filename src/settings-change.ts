import {
    type Board,
    type Column,
    type GlobalSettings,
    move,
    newBoard,
    type Preset,
    renameFilters,
    type Settings,
} from './settings';
import { decodeSettings, type DecodeError, encodeSettings } from './settings-file';

export type SettingsChange =
    | { type: 'CreateBoard'; id: string; name: string; preset: Preset }
    | { type: 'SaveBoard'; before: Board; board: Board }
    | { type: 'DeleteBoard'; before: Board }
    | { type: 'MoveBoard'; id: string; target: string }
    | { type: 'ToggleColumn'; boardId: string; index: number; name: string }
    | { type: 'MoveColumn'; boardId: string; from: number; to: number; before: Column[] }
    | { type: 'SaveColumn'; boardId: string; index: number; column: Column; before: Column[] }
    | { type: 'RemoveColumn'; boardId: string; index: number; before: Column[] }
    | { type: 'SaveGlobalSettings'; before: GlobalSettings; settings: GlobalSettings }
    | { type: 'RenamePath'; from: string; to: string }
    | { type: 'ImportSettings'; settings: Settings };

export type ChangeError = DecodeError | { _tag: 'SettingsConflict' | 'InvalidChange'; message: string };
type ChangeResult = { ok: true; settings: Settings } | { ok: false; error: ChangeError };

const conflict = {
    ok: false,
    error: {
        _tag: 'SettingsConflict',
        message: 'Settings changed elsewhere. Review the current settings and try again.',
    },
} as const;

function invalid(message: string): ChangeResult {
    return { ok: false, error: { _tag: 'InvalidChange', message } };
}

function same(a: unknown, b: unknown): boolean {
    return JSON.stringify(a) === JSON.stringify(b);
}

// Only this private copy is changed. Dialog snapshots are compared at the head of
// the write queue; relative actions (such as a toggle) use the latest saved value.
export function changeSettings(current: Settings, change: SettingsChange): ChangeResult {
    const draft = structuredClone(current);
    const boards = draft.boardConfigs;
    switch (change.type) {
        case 'CreateBoard':
        case 'SaveBoard': {
            const board =
                change.type === 'CreateBoard'
                    ? newBoard(change.id, change.name, change.preset, draft.globalSettings.defaultColumnNames)
                    : { ...change.board, name: change.board.name.trim() };
            const index = boards.findIndex((item) => item.id === board.id);
            if (change.type === 'SaveBoard' ? !same(boards[index], change.before) : index !== -1)
                return conflict;
            if (!board.name) return invalid('Enter a board name.');
            if (
                boards.some(
                    (item) => item.id !== board.id && item.name.toLowerCase() === board.name.toLowerCase(),
                )
            ) {
                return invalid('Choose a unique board name.');
            }
            if (index < 0) boards.push(board);
            else boards[index] = board;
            break;
        }
        case 'DeleteBoard': {
            const index = boards.findIndex((item) => item.id === change.before.id);
            if (!same(boards[index], change.before)) return conflict;
            boards.splice(index, 1);
            break;
        }
        case 'MoveBoard': {
            const from = boards.findIndex((board) => board.id === change.id);
            const to = boards.findIndex((board) => board.id === change.target);
            if (from < 0 || to < 0) return conflict;
            move(boards, from, to);
            break;
        }
        case 'ToggleColumn':
        case 'MoveColumn':
        case 'SaveColumn':
        case 'RemoveColumn': {
            const columns = boards.find((board) => board.id === change.boardId)?.columns;
            if (!columns) return conflict;
            if (change.type === 'ToggleColumn') {
                const item = columns[change.index];
                if (!item || item.name !== change.name) return conflict;
                item.collapsed = !item.collapsed;
            } else {
                if (!same(columns, change.before)) return conflict;
                if (change.type === 'MoveColumn') {
                    if (!columns[change.from] || !columns[change.to]) return conflict;
                    move(columns, change.from, change.to);
                } else if (change.type === 'RemoveColumn') {
                    if (!columns[change.index]) return conflict;
                    columns.splice(change.index, 1);
                } else {
                    if (!columns[change.index] && change.index !== columns.length) return conflict;
                    columns.splice(change.index, 1, change.column);
                }
            }
            break;
        }
        case 'SaveGlobalSettings':
            if (!same(draft.globalSettings, change.before)) return conflict;
            draft.globalSettings = change.settings;
            break;
        case 'RenamePath':
            if (!renameFilters(draft, change.from, change.to)) return { ok: true, settings: current };
            break;
        case 'ImportSettings':
            return decodeSettings(encodeSettings(change.settings));
    }
    // Validate the actual wire representation before it can replace data.json.
    return decodeSettings(encodeSettings(draft));
}
