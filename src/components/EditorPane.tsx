import React, { useEffect } from 'react';
import Editor, { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import { Save, X, FileCode2 } from 'lucide-react';
import { OpenTab, ThemeId } from '../types';

loader.config({ monaco });

function detectLanguage(filePath: string): string {
  const ext = filePath.split('.').pop()?.toLowerCase() || '';
  const map: Record<string, string> = {
    ts: 'typescript',
    tsx: 'typescript',
    js: 'javascript',
    jsx: 'javascript',
    json: 'json',
    css: 'css',
    scss: 'scss',
    html: 'html',
    md: 'markdown',
    py: 'python',
    go: 'go',
    rs: 'rust',
    yml: 'yaml',
    yaml: 'yaml',
    sh: 'shell',
    ps1: 'powershell',
    sql: 'sql',
    xml: 'xml',
  };
  return map[ext] || 'plaintext';
}

interface EditorPaneProps {
  tabs: OpenTab[];
  activePath: string | null;
  theme: ThemeId;
  onSelectTab: (path: string) => void;
  onCloseTab: (path: string) => void;
  onChangeContent: (path: string, content: string) => void;
  onSaveTab: (path: string) => void;
}

export const EditorPane: React.FC<EditorPaneProps> = ({
  tabs,
  activePath,
  theme,
  onSelectTab,
  onCloseTab,
  onChangeContent,
  onSaveTab,
}) => {
  const activeTab = tabs.find((t) => t.path === activePath) || null;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && activeTab) {
        e.preventDefault();
        onSaveTab(activeTab.path);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, onSaveTab]);

  if (tabs.length === 0) {
    return (
      <div className="pane-empty">
        <FileCode2 size={36} className="muted-icon" />
        <p>Select a file from Explorer or ask AntiGem Agent to create code.</p>
      </div>
    );
  }

  return (
    <div className="editor-pane">
      <div className="tab-strip">
        {tabs.map((tab) => {
          const dirty = tab.content !== tab.savedContent;
          return (
            <div
              key={tab.path}
              className={`editor-tab ${tab.path === activePath ? 'active' : ''}`}
              onClick={() => onSelectTab(tab.path)}
              title={tab.path}
            >
              <span className="truncate">{tab.name}</span>
              {dirty && <span className="dirty-dot" title="Unsaved changes" />}
              <button
                className="tab-close"
                onClick={(e) => {
                  e.stopPropagation();
                  onCloseTab(tab.path);
                }}
              >
                <X size={12} />
              </button>
            </div>
          );
        })}
        {activeTab && activeTab.content !== activeTab.savedContent && (
          <button className="save-pill" onClick={() => onSaveTab(activeTab.path)} title="Save (Ctrl+S)">
            <Save size={12} /> Save
          </button>
        )}
      </div>

      {activeTab && (
        <div className="monaco-wrap">
          <Editor
            height="100%"
            language={detectLanguage(activeTab.path)}
            value={activeTab.content}
            theme={theme === 'light' ? 'vs' : 'vs-dark'}
            onChange={(val) => onChangeContent(activeTab.path, val ?? '')}
            options={{
              fontSize: 13,
              minimap: { enabled: false },
              scrollBeyondLastLine: false,
              automaticLayout: true,
              tabSize: 2,
              wordWrap: 'on',
            }}
          />
        </div>
      )}
    </div>
  );
};
