import * as Equal from 'effect/Equal';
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

// Compare dialog snapshots at the head of the queue. Relative actions such as a
// toggle apply to the latest saved value. Copy only the collections we edit.
export function changeSettings(current: Settings, change: SettingsChange): ChangeResult {
    const boards = current.boardConfigs.slice();
    let draft: Settings = { ...current, boardConfigs: boards };
    switch (change.type) {
        case 'CreateBoard':
        case 'SaveBoard': {
            const board =
                change.type === 'CreateBoard'
                    ? newBoard(change.id, change.name, change.preset, draft.globalSettings.defaultColumnNames)
                    : { ...change.board, name: change.board.name.trim() };
            const index = boards.findIndex((item) => item.id === board.id);
            if (change.type === 'SaveBoard' ? !Equal.equals(boards[index], change.before) : index !== -1)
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
            if (!Equal.equals(boards[index], change.before)) return conflict;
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
            const index = boards.findIndex((board) => board.id === change.boardId);
            const board = boards[index];
            if (!board) return conflict;
            const columns = board.columns.slice();
            if (change.type === 'ToggleColumn') {
                const item = columns[change.index];
                if (!item || item.name !== change.name) return conflict;
                columns[change.index] = { ...item, collapsed: !item.collapsed };
            } else {
                if (!Equal.equals(board.columns, change.before)) return conflict;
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
            boards[index] = { ...board, columns };
            break;
        }
        case 'SaveGlobalSettings':
            if (!Equal.equals(current.globalSettings, change.before)) return conflict;
            draft.globalSettings = change.settings;
            break;
        case 'RenamePath':
            draft = structuredClone(current);
            if (!renameFilters(draft, change.from, change.to)) return { ok: true, settings: current };
            break;
        case 'ImportSettings':
            draft = change.settings;
            break;
    }
    // Validate the actual wire representation before it can replace data.json.
    return decodeSettings(encodeSettings(draft));
}
