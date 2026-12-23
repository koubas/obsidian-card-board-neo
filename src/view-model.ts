import * as Schema from 'effect/Schema';
import type { Board } from './settings';
import { boardId } from './settings-schema';

export const pageSize = 50;
const isStoredView = Schema.is(Schema.Struct({ boardId }));

export interface ViewModel {
    boardId?: string;
    limits: ReadonlyMap<string, number>;
}

export type ViewMsg =
    | { type: 'ViewRestored'; state: unknown }
    | { type: 'BoardSelected'; boardId: string }
    | { type: 'MoreRequested'; column: string }
    | { type: 'Refresh' };

// Each leaf owns its selection and pagination. All leaves share the vault model.
export function updateView(previous: ViewModel, msg: ViewMsg, boards: readonly Board[]) {
    let id = previous.boardId;
    if (msg.type === 'BoardSelected') id = msg.boardId;
    if (msg.type === 'ViewRestored' && isStoredView(msg.state)) id = msg.state.boardId;
    const board = boards.find((item) => item.id === id) ?? boards[0];
    const reset = board?.id !== previous.boardId;
    let limits = reset ? new Map<string, number>() : previous.limits;
    if (!reset && msg.type === 'MoreRequested') {
        limits = new Map(limits).set(msg.column, (limits.get(msg.column) ?? pageSize) + pageSize);
    }
    const model: ViewModel = { boardId: board?.id, limits };
    return { model, board, reset, saveLayout: reset && msg.type === 'BoardSelected' };
}
