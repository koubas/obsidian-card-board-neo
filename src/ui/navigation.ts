import { MarkdownView, Platform } from 'obsidian';
import { searchTag } from '../integrations';
import type CardBoardPlugin from '../main';
import type { Navigation } from '../model';
import { BoardView, viewType } from './board-view';

// Host calls are executed by the Navigate command. Check interruption after
// non-cancellable workspace operations before changing focus or opening a modal.
export async function navigate(plugin: CardBoardPlugin, destination: Navigation, signal: AbortSignal) {
    const { workspace, vault } = plugin.app;
    switch (destination.type) {
        case 'BoardsRequested': {
            let leaf = workspace.getLeavesOfType(viewType)[0];
            if (!leaf) {
                leaf = workspace.getLeaf('tab');
                await leaf.setViewState({ type: viewType, active: true });
                signal.throwIfAborted();
            }
            await workspace.revealLeaf(leaf);
            signal.throwIfAborted();
            workspace.setActiveLeaf(leaf, { focus: true });
            if (leaf.view instanceof BoardView) {
                if (destination.boardId) leaf.view.select(destination.boardId);
                if (!plugin.model.settings.boardConfigs.length) leaf.view.createBoard();
            }
            return;
        }
        case 'SourceRequested': {
            const file = vault.getFileByPath(destination.path);
            if (!file) throw new Error(`Note not found: ${destination.path}.`);
            let leaf = workspace
                .getLeavesOfType('markdown')
                .find(({ view }) => view instanceof MarkdownView && view.file === file);
            if (!leaf) {
                leaf = workspace.getLeaf(Platform.isMobile ? 'tab' : 'split');
                await leaf.openFile(file);
                signal.throwIfAborted();
            }
            await workspace.revealLeaf(leaf);
            signal.throwIfAborted();
            workspace.setActiveLeaf(leaf, { focus: true });
            leaf.setEphemeralState({ line: destination.line });
            return;
        }
        case 'LinkClicked':
            return workspace.openLinkText(destination.href, destination.sourcePath, 'tab');
        case 'TagClicked':
            searchTag(plugin.app, destination.tag);
            return;
        case 'ProjectLinkClicked':
            window.open('https://github.com/roovo/obsidian-card-board');
            return;
        case 'LayoutSaveRequested':
            workspace.requestSaveLayout();
            return;
    }
}
