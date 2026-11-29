import { DocumentTab } from '../core/types';
import { MarkdownPipeline } from '../core/parser/markdown';

export type StoreListener = () => void;

/**
 * Reactive Multi-Tab Document Store
 */
class DocumentStore {
  private tabs: DocumentTab[] = [];
  private activeTabId: string | null = null;
  private listeners: Set<StoreListener> = new Set();
  private diagramsMap: Map<string, Map<string, string>> = new Map();

  public subscribe(listener: StoreListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    this.listeners.forEach((listener) => listener());
  }

  public getTabs(): DocumentTab[] {
    return [...this.tabs];
  }

  public getActiveTab(): DocumentTab | null {
    if (!this.activeTabId) return null;
    return this.tabs.find((t) => t.id === this.activeTabId) || null;
  }

  public getActiveDiagrams(): Map<string, string> {
    if (!this.activeTabId) return new Map();
    return this.diagramsMap.get(this.activeTabId) || new Map();
  }

  public openTab(
    name: string,
    path: string,
    content: string,
    fileHandle?: FileSystemFileHandle,
    lastModified?: number
  ): string {
    // If already open, switch to it and update fileHandle if provided
    const existing = this.tabs.find((t) => t.path === path && path !== '');
    if (existing) {
      if (fileHandle) existing.fileHandle = fileHandle;
      if (lastModified) existing.lastModified = lastModified;
      this.activeTabId = existing.id;
      this.notify();
      return existing.id;
    }

    const id = `tab-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const { document: parsed, diagrams } = MarkdownPipeline.parse(content);
    this.diagramsMap.set(id, diagrams);

    const newTab: DocumentTab = {
      id,
      name,
      path,
      content,
      parsed,
      scrollPosition: 0,
      isModified: false,
      fileHandle,
      lastModified,
    };

    this.tabs.push(newTab);
    this.activeTabId = id;
    this.notify();
    return id;
  }

  /**
   * Reloads a specific tab from its underlying FileSystemFileHandle or content source.
   * Forces reading the actual disk content without relying solely on cached timestamps.
   * If the content actually changed, re-parses and updates the reactive state.
   */
  public async reloadTab(tabId: string, force = false): Promise<boolean> {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab) return false;

    // 1. If tab has a modern FileSystemFileHandle, read directly from disk
    if (tab.fileHandle) {
      try {
        // Query / verify read permission if needed
        const handle = tab.fileHandle as FileSystemFileHandle & {
          queryPermission?: (descriptor: { mode: string }) => Promise<PermissionState>;
          requestPermission?: (descriptor: { mode: string }) => Promise<PermissionState>;
        };

        if (handle.queryPermission) {
          const perm = await handle.queryPermission({ mode: 'read' });
          if (perm !== 'granted' && handle.requestPermission) {
            const requested = await handle.requestPermission({ mode: 'read' });
            if (requested !== 'granted') return false;
          }
        }

        const file = await tab.fileHandle.getFile();
        const newContent = await file.text();

        // Check if content has actually changed or if force reload was requested
        if (!force && newContent === tab.content && !tab.isModified) {
          tab.lastModified = file.lastModified;
          return false;
        }

        const { document: parsed, diagrams } = MarkdownPipeline.parse(newContent);
        this.diagramsMap.set(tabId, diagrams);

        tab.content = newContent;
        tab.parsed = parsed;
        tab.lastModified = file.lastModified;
        tab.isModified = false;
        this.notify();
        return true;
      } catch (err) {
        console.warn(`Failed to reload tab ${tab.name} from file handle:`, err);
        return false;
      }
    }

    return false;
  }

  /**
   * Reloads the currently active tab.
   */
  public async reloadActiveTab(force = false): Promise<boolean> {
    if (!this.activeTabId) return false;
    return this.reloadTab(this.activeTabId, force);
  }

  public closeTab(tabId: string): void {
    const index = this.tabs.findIndex((t) => t.id === tabId);
    if (index === -1) return;

    this.tabs.splice(index, 1);
    this.diagramsMap.delete(tabId);

    if (this.activeTabId === tabId) {
      if (this.tabs.length > 0) {
        // Activate adjacent tab
        const nextIndex = Math.min(index, this.tabs.length - 1);
        this.activeTabId = this.tabs[nextIndex].id;
      } else {
        this.activeTabId = null;
      }
    }

    this.notify();
  }

  public setActiveTab(tabId: string): void {
    if (this.activeTabId === tabId) return;
    const exists = this.tabs.some((t) => t.id === tabId);
    if (exists) {
      this.activeTabId = tabId;
      this.notify();
    }
  }

  public updateTabContent(tabId: string, content: string): void {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab) return;

    const { document: parsed, diagrams } = MarkdownPipeline.parse(content);
    this.diagramsMap.set(tabId, diagrams);

    tab.content = content;
    tab.parsed = parsed;
    tab.isModified = true;
    this.notify();
  }
}

export const documentStore = new DocumentStore();
