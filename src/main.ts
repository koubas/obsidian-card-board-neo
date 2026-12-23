/*! Based on CardBoard 0.7.9 by roovo: https://github.com/roovo/obsidian-card-board (MIT). */
import { Notice, Plugin, type TAbstractFile, TFile, TFolder } from 'obsidian';
import type { Input } from './model';
import { createRuntime } from './runtime';
import type { Board, Preset } from './settings';
import type { SettingsChange } from './settings-change';
import { BoardView, viewType } from './ui/board-view';
import { navigate } from './ui/navigation';
import { BoardSettingsTab, confirmImport } from './ui/settings-tab';
import { reportError } from './ui/shared';
import { settingsStore, vaultSource, vaultWriter } from './vault';

export default class CardBoardPlugin extends Plugin {
    private readonly boardCommands = new Map<string, string>();
    private tab?: BoardSettingsTab;
    private stopped = false;
    private readonly runtime = createRuntime({
        settings: settingsStore(this),
        notes: vaultSource(this.app),
        writer: vaultWriter(this.app),
        navigate: (destination, signal) => navigate(this, destination, signal),
        confirmImport: (settings) => confirmImport(this, settings),
        showBackup: (path) => {
            new Notice(`${this.manifest.name} settings backed up to ${path}`);
        },
        syncSettings: () => {
            // Obsidian exposes a mutable settings property. Keep its copy separate.
            this.settings = structuredClone(this.model.settings);
            if (!this.tab) return;
            this.syncCommands();
            this.tab.update();
        },
        redraw: () => {
            for (const view of this.views()) view.refresh();
        },
        report: reportError,
    });

    get model() {
        return this.runtime.model;
    }

    async onload() {
        try {
            await this.runtime.start();
        } catch (error) {
            if (this.stopped) return;
            reportError(error);
            await this.runtime.dispose();
            throw error;
        }
        if (this.stopped) return;
        this.registerView(viewType, (leaf) => new BoardView(leaf, this));
        this.registerHoverLinkSource(this.manifest.id, { display: this.manifest.name, defaultMod: true });
        const open = () => this.send({ type: 'BoardsRequested' });
        this.addRibbonIcon('columns-3', 'Open task boards', open);
        this.addCommand({ id: 'open-boards', name: 'Open boards', callback: open });
        this.syncCommands();
        this.tab = new BoardSettingsTab(this);
        this.addSettingTab(this.tab);
        this.app.workspace.onLayoutReady(() => {
            if (this.stopped) return;
            this.watchVault();
            this.send({ type: 'LayoutReady', hasViews: this.views().length > 0 });
        });
    }

    onunload() {
        this.stopped = true;
        void this.runtime.dispose().catch(reportError);
    }

    onExternalSettingsChange() {
        this.send({ type: 'SettingsRequested' });
    }

    // Dialogs await the result before closing. Ordinary event handlers just send a message.
    request(msg: Input) {
        return this.runtime.dispatch(msg);
    }

    send(msg: Input) {
        if (this.stopped) return;
        void this.request(msg).catch((error: unknown) => {
            if (!this.stopped) reportError(error);
        });
    }

    save(change: SettingsChange) {
        return this.request({ type: 'SettingsChangeRequested', change });
    }

    createBoard(name: string, preset: Preset) {
        return this.runtime.createBoard(name, preset);
    }

    moveBoard(boards: Board[], from: number, to: number) {
        const source = boards[from];
        const target = boards[to];
        if (!source || !target || source === target) return;
        this.send({
            type: 'SettingsChangeRequested',
            change: { type: 'MoveBoard', id: source.id, target: target.id },
        });
    }

    private syncCommands() {
        const boards = this.model.settings.boardConfigs;
        for (const [id, name] of this.boardCommands) {
            if (!boards.some((board) => board.id === id && board.name === name)) {
                this.removeCommand(`open-${id}`);
                this.boardCommands.delete(id);
            }
        }
        for (const { id, name } of boards) {
            if (this.boardCommands.has(id)) continue;
            this.addCommand({
                id: `open-${id}`,
                name: `Open ${name}`,
                callback: () => this.send({ type: 'BoardsRequested', boardId: id }),
            });
            this.boardCommands.set(id, name);
        }
    }

    private views() {
        return this.app.workspace
            .getLeavesOfType(viewType)
            .map((leaf) => leaf.view)
            .filter((view) => view instanceof BoardView);
    }

    private watchVault() {
        const { vault } = this.app;
        const changed = (file: TAbstractFile) => {
            if (file instanceof TFile) this.send({ type: 'FileChanged', path: file.path });
        };
        this.registerEvent(vault.on('create', changed));
        this.registerEvent(vault.on('modify', changed));
        this.registerEvent(
            vault.on('delete', (file) => {
                this.send(
                    file instanceof TFolder
                        ? { type: 'FolderDeleted' }
                        : { type: 'FileDeleted', path: file.path },
                );
            }),
        );
        this.registerEvent(
            vault.on('rename', (file, from) => {
                this.send({ type: 'PathRenamed', from, to: file.path, folder: file instanceof TFolder });
            }),
        );
    }
}
