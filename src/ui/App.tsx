import React, { useState, useEffect } from 'react';
import { Navbar } from './components/Navbar';
import { DynamicOutline } from './components/DynamicOutline';
import { DocumentViewer } from './components/DocumentViewer';
import { DiagnosticsDrawer } from './components/DiagnosticsDrawer';
import { PresentationView } from './components/PresentationView';
import { DiagramModal } from './components/DiagramModal';
import { DiagramThemeModal } from './components/DiagramThemeModal';
import { WorkspaceTree } from './components/WorkspaceTree';
import { FileDropOverlay } from './components/FileDropOverlay';
import { AnnotationDrawer } from './components/annotations/AnnotationDrawer';
import { DomHighlighter } from '../services/highlighter.dom';
import { annotationStore } from '../services/annotation.store';
import { Annotation } from '../core/types/annotation';
import { ThemeService } from '../services/theme.service';
import { EmbedBridgeService } from '../services/embed-bridge.service';
import { I18nService } from '../services/i18n.service';
import { FullscreenService } from '../services/fullscreen.service';
import { documentStore } from '../services/document.store';
import { ExportDispatcher, ExportFormat } from '../services/exporters';
import { SAMPLE_MARKDOWN } from '../core/sample';
import { ReadingTheme } from '../core/types';
import { ListTree, Sun, Moon, Maximize2 } from 'lucide-react';

const isEmbedMode = (): boolean => {
  try {
    return new URLSearchParams(window.location.search).get('embed') === '1';
  } catch {
    return false;
  }
};

export const App: React.FC = () => {
  const [embedMode] = useState<boolean>(isEmbedMode);
  const [theme, setTheme] = useState<ReadingTheme>('dark');
  const [activeTab, setActiveTab] = useState(documentStore.getActiveTab());
  const [showPresentation, setShowPresentation] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [showDiagramThemes, setShowDiagramThemes] = useState(false);
  const [showWorkspaceTree, setShowWorkspaceTree] = useState(false);
  const [showAnnotations, setShowAnnotations] = useState(false);
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [externalEditAnnotation, setExternalEditAnnotation] = useState<Annotation | null>(null);
  const [showOutline, setShowOutline] = useState<boolean>(() => {
    if (isEmbedMode()) return false;
    try {
      return localStorage.getItem('markdown_reader_show_outline') !== 'false';
    } catch {
      return true;
    }
  });
  const [diagramStyleVersion, setDiagramStyleVersion] = useState(0);
  const [activeHeadingId, setActiveHeadingId] = useState<string | undefined>();
  const [focusedDiagram, setFocusedDiagram] = useState<{ svgHtml: string; rawCode: string } | null>(null);

  // Initialize theme and language on mount
  useEffect(() => {
    const initialTheme = ThemeService.initialize();
    setTheme(initialTheme);
    I18nService.initialize();
  }, []);

  // Subscribe to document store changes
  useEffect(() => {
    const unsubscribe = documentStore.subscribe(() => {
      setActiveTab(documentStore.getActiveTab());
    });
    return unsubscribe;
  }, []);

  // Attach postMessage embed bridge for external governance portals
  useEffect(() => {
    return EmbedBridgeService.attach((nextTheme) => {
      setTheme(nextTheme);
      ThemeService.setTheme(nextTheme);
    });
  }, []);

  // Sync annotations when activeTab changes or annotation store updates
  useEffect(() => {
    const update = () => {
      if (activeTab?.id) {
        setAnnotations(annotationStore.getAnnotations(activeTab.id));
      } else {
        setAnnotations([]);
      }
    };
    update();
    const unsubscribe = annotationStore.subscribe(update);
    return unsubscribe;
  }, [activeTab?.id]);

  // Window Focus Auto-Refresh: when user switches back from VS Code/external editor, check if file changed
  useEffect(() => {
    let lastCheck = 0;
    const onWindowFocus = () => {
      const now = Date.now();
      // Throttle window focus checks to at most once every 1.5 seconds to preserve battery and memory
      if (now - lastCheck < 1500) return;
      lastCheck = now;

      if (activeTab?.fileHandle) {
        documentStore.reloadActiveTab();
      }
    };

    window.addEventListener('focus', onWindowFocus);
    return () => window.removeEventListener('focus', onWindowFocus);
  }, [activeTab?.id, activeTab?.fileHandle]);

  const handleToggleOutline = () => {
    setShowOutline((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('markdown_reader_show_outline', String(next));
      } catch {
        // Fallback for isolated storage contexts
      }
      return next;
    });
  };

  // Global Keyboard Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        FullscreenService.toggleFullscreen();
      } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'b' || (e.shiftKey && e.key.toLowerCase() === 'o'))) {
        e.preventDefault();
        handleToggleOutline();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'h') {
        e.preventDefault();
        setShowAnnotations((prev) => !prev);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'w') {
        e.preventDefault();
        if (activeTab) {
          documentStore.closeTab(activeTab.id);
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        if (activeTab) {
          setShowPresentation((prev) => !prev);
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r') {
        // Refresh active document from disk if handle exists
        if (activeTab?.fileHandle) {
          e.preventDefault();
          documentStore.reloadActiveTab(true);
        }
      } else if (e.key === 'F5') {
        if (activeTab?.fileHandle) {
          e.preventDefault();
          documentStore.reloadActiveTab(true);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeTab]);

  // Smart Scrollspy: Automatically tracks active heading as user scrolls
  useEffect(() => {
    if (!activeTab?.parsed) return;

    const scrollContainer = document.getElementById('document-scroll-container');
    if (!scrollContainer) return;

    const headingElements = scrollContainer.querySelectorAll('h1, h2, h3, h4');
    if (headingElements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setActiveHeadingId(entry.target.id);
          }
        });
      },
      {
        root: scrollContainer,
        rootMargin: '-10% 0px -75% 0px',
        threshold: 0,
      }
    );

    headingElements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [activeTab?.id, activeTab?.parsed]);

  const handleThemeChange = (newTheme: ReadingTheme) => {
    setTheme(newTheme);
    ThemeService.setTheme(newTheme);
  };

  const handleLoadSample = () => {
    documentStore.openTab('دليل_المحطة_التقني.md', 'sample://guide.md', SAMPLE_MARKDOWN);
  };

  const handleExportFormat = (format: ExportFormat) => {
    if (activeTab?.parsed) {
      ExportDispatcher.export(format, activeTab.parsed, {
        filename: activeTab.name,
        theme,
        locale: I18nService.getLocale(),
        diagrams: documentStore.getActiveDiagrams(),
      });
    }
  };

  const handleSelectHeading = (id: string) => {
    setActiveHeadingId(id);
    const element = document.getElementById(id);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="h-screen max-h-screen overflow-hidden flex flex-col bg-theme-bg text-theme-text">
      {/* Top Navbar (Full App) OR Minimal 3-Button Reader Bar (?embed=1) */}
      {embedMode ? (
        <div className="flex items-center justify-end gap-2 px-3 py-1.5 bg-theme-surface border-b border-theme-border shrink-0">
          <button
            onClick={handleToggleOutline}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium transition-colors cursor-pointer ${
              showOutline
                ? 'bg-theme-accent/15 border-theme-accent text-theme-accent'
                : 'bg-theme-bg border-theme-border text-theme-text hover:border-theme-accent'
            }`}
            title={I18nService.getLocale() === 'ar' ? 'فهرس المحتويات' : 'Table of Contents'}
          >
            <ListTree className="w-3.5 h-3.5" />
            <span>{I18nService.getLocale() === 'ar' ? 'الفهرس' : 'Outline'}</span>
          </button>
          <button
            onClick={() => handleThemeChange(theme === 'dark' ? 'light' : 'dark')}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-theme-bg border border-theme-border hover:border-theme-accent text-xs font-medium text-theme-text transition-colors cursor-pointer"
            title={I18nService.getLocale() === 'ar' ? 'تبديل الوضع الليلي/النهاري' : 'Toggle Light/Dark Theme'}
          >
            {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            <span>{theme === 'dark' ? (I18nService.getLocale() === 'ar' ? 'نهاري' : 'Light') : (I18nService.getLocale() === 'ar' ? 'ليلي' : 'Dark')}</span>
          </button>
          <button
            onClick={() => FullscreenService.toggleFullscreen()}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-theme-bg border border-theme-border hover:border-theme-accent text-xs font-medium text-theme-text transition-colors cursor-pointer"
            title={I18nService.getLocale() === 'ar' ? 'تكبير الشاشة' : 'Fullscreen'}
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>{I18nService.getLocale() === 'ar' ? 'تكبير' : 'Fullscreen'}</span>
          </button>
        </div>
      ) : (
        <Navbar
          currentTheme={theme}
          onThemeChange={handleThemeChange}
          onTogglePresentation={() => setShowPresentation(true)}
          onToggleDiagnostics={() => setShowDiagnostics((prev) => !prev)}
          onExportFormat={handleExportFormat}
          onOpenDiagramThemes={() => setShowDiagramThemes(true)}
          onToggleWorkspace={() => setShowWorkspaceTree((prev) => !prev)}
          onToggleOutline={handleToggleOutline}
          onToggleAnnotations={() => setShowAnnotations((prev) => !prev)}
          hasOpenTabs={activeTab !== null}
          hasOpenWorkspace={showWorkspaceTree}
          hasOpenOutline={showOutline}
          hasOpenAnnotations={showAnnotations}
          headingsCount={activeTab?.parsed?.headings.length}
          annotationCount={annotations.length}
        />
      )}

      {/* Main Workspace Body */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Workspace Directory Tree Explorer */}
        {showWorkspaceTree && (
          <WorkspaceTree onClose={() => setShowWorkspaceTree(false)} />
        )}

        {/* Dynamic Table of Contents (Outline) */}
        {showOutline && activeTab?.parsed && (
          <DynamicOutline
            headings={activeTab.parsed.headings}
            activeHeadingId={activeHeadingId}
            onSelectHeading={handleSelectHeading}
            onClose={() => setShowOutline(false)}
          />
        )}

        {/* Floating Quick-Expand Edge Trigger */}
        {!showOutline && activeTab?.parsed && activeTab.parsed.headings.length > 0 && (
          <button
            onClick={handleToggleOutline}
            className={`absolute top-3 ${I18nService.getLocale() === 'ar' ? 'right-3' : 'left-3'} z-20 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-theme-surface/90 hover:bg-theme-surface border border-theme-border shadow-md backdrop-blur-xs text-xs font-medium text-theme-text hover:text-theme-accent transition-all cursor-pointer`}
            title={`${I18nService.getLocale() === 'ar' ? 'إظهار فهرس المحتويات' : 'Show Table of Contents'} (Ctrl+B)`}
          >
            <ListTree className="w-3.5 h-3.5 text-theme-accent" />
            <span className="hidden sm:inline text-[11px]">{I18nService.getLocale() === 'ar' ? 'الفهرس' : 'Outline'}</span>
            <span className="text-[10px] px-1 rounded bg-theme-bg text-theme-muted font-mono border border-theme-border/60">
              {activeTab.parsed.headings.length}
            </span>
          </button>
        )}

        {/* Central Markdown Render View */}
        <DocumentViewer
          document={activeTab?.parsed || null}
          docId={activeTab?.id || ''}
          annotations={annotations}
          diagrams={documentStore.getActiveDiagrams()}
          theme={theme}
          diagramStyleVersion={diagramStyleVersion}
          onLoadSample={handleLoadSample}
          onFocusDiagram={(svgHtml, rawCode) => setFocusedDiagram({ svgHtml, rawCode })}
          externalEditAnnotation={externalEditAnnotation}
          onClearExternalEdit={() => setExternalEditAnnotation(null)}
        />

        {/* Highlights & Reference Annotations Drawer */}
        {activeTab && (
          <AnnotationDrawer
            isOpen={showAnnotations}
            docId={activeTab.id}
            docTitle={activeTab.name}
            annotations={annotations}
            onClose={() => setShowAnnotations(false)}
            onNavigateTo={(id) => {
              const container = document.getElementById('document-scroll-container');
              if (container) {
                DomHighlighter.scrollToAnnotation(container, id);
              }
            }}
            onOpenEdit={(item) => setExternalEditAnnotation(item)}
          />
        )}
      </div>

      {/* Global Drag-and-Drop Dropzone Overlay */}
      <FileDropOverlay />

      {/* Diagram Theming & Custom Palette Modal */}
      <DiagramThemeModal
        isOpen={showDiagramThemes}
        onClose={() => setShowDiagramThemes(false)}
        onThemeChanged={() => setDiagramStyleVersion((v) => v + 1)}
      />

      {/* Fullscreen Interactive Diagram Studio Modal */}
      {focusedDiagram && (
        <DiagramModal
          isOpen={true}
          onClose={() => setFocusedDiagram(null)}
          svgHtml={focusedDiagram.svgHtml}
          rawCode={focusedDiagram.rawCode}
        />
      )}

      {/* Health Inspector Drawer */}
      {activeTab?.parsed && (
        <DiagnosticsDrawer
          isOpen={showDiagnostics}
          onClose={() => setShowDiagnostics(false)}
          stats={activeTab.parsed.stats}
          diagnostics={activeTab.parsed.diagnostics}
        />
      )}

      {/* Instant Presentation Slide Deck */}
      {showPresentation && activeTab && (
        <PresentationView
          rawMarkdown={activeTab.content}
          onClose={() => setShowPresentation(false)}
        />
      )}
    </div>
  );
};
