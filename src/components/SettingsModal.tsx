import React, { useEffect, useState } from 'react';
import { X, Cpu, Palette, Terminal } from 'lucide-react';
import { ApprovalMode, PROVIDERS, ProviderId, ThemeId } from '../types';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  provider: ProviderId;
  setProvider: (p: ProviderId) => void;
  model: string;
  setModel: (m: string) => void;
  apiKeys: Record<ProviderId, string>;
  setApiKeys: (keys: Record<ProviderId, string>) => void;
  baseUrls: Record<ProviderId, string>;
  setBaseUrls: (urls: Record<ProviderId, string>) => void;
  theme: ThemeId;
  setTheme: (t: ThemeId) => void;
  approvalMode: ApprovalMode;
  setApprovalMode: (m: ApprovalMode) => void;
  globalContext: string;
  setGlobalContext: (c: string) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  provider,
  setProvider,
  model,
  setModel,
  apiKeys,
  setApiKeys,
  baseUrls,
  setBaseUrls,
  theme,
  setTheme,
  approvalMode,
  setApprovalMode,
  globalContext,
  setGlobalContext,
}) => {
  const [detected, setDetected] = useState<Record<string, string | null>>({});

  useEffect(() => {
    if (open) {
      window.antigem.detectAgents().then(setDetected).catch(() => {});
    }
  }, [open]);

  if (!open) return null;

  const cfg = PROVIDERS[provider];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>AntiGem PC Settings</h2>
          <button className="icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <div className="setting-group">
            <label>
              <Cpu size={13} /> Active Agent / Provider
            </label>
            <select
              value={provider}
              onChange={(e) => {
                const next = e.target.value as ProviderId;
                setProvider(next);
                setModel(PROVIDERS[next].models[0]);
              }}
            >
              {(Object.keys(PROVIDERS) as ProviderId[]).map((pid) => (
                <option key={pid} value={pid}>
                  {PROVIDERS[pid].label}
                </option>
              ))}
            </select>
          </div>

          <div className="setting-row">
            <div className="setting-group">
              <label>Model / CLI</label>
              <input
                value={model}
                onChange={(e) => setModel(e.target.value)}
                list="provider-models"
                placeholder={cfg.models[0]}
              />
              <datalist id="provider-models">
                {cfg.models.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>

            <div className="setting-group">
              <label>Command Approval</label>
              <select value={approvalMode} onChange={(e) => setApprovalMode(e.target.value as ApprovalMode)}>
                <option value="auto">Auto-run commands</option>
                <option value="ask">Ask before running commands</option>
              </select>
            </div>
          </div>

          {provider !== 'cli' && (
            <div className="setting-row">
              <div className="setting-group">
                <label>{cfg.badge} API Key</label>
                <input
                  type="password"
                  value={apiKeys[provider] || ''}
                  onChange={(e) => setApiKeys({ ...apiKeys, [provider]: e.target.value })}
                  placeholder="Enter API key (optional for local Ollama)"
                />
              </div>

              {provider !== 'gemini' && (
                <div className="setting-group">
                  <label>Base URL</label>
                  <input
                    value={baseUrls[provider] || cfg.defaultBaseUrl || ''}
                    onChange={(e) => setBaseUrls({ ...baseUrls, [provider]: e.target.value })}
                    placeholder={cfg.defaultBaseUrl}
                  />
                </div>
              )}
            </div>
          )}

          <div className="setting-group">
            <label>
              <Palette size={13} /> Theme
            </label>
            <div className="theme-pills">
              {(['obsidian', 'midnight', 'light'] as ThemeId[]).map((t) => (
                <button
                  key={t}
                  className={`mini-btn ${theme === t ? 'primary' : ''}`}
                  onClick={() => setTheme(t)}
                >
                  {t === 'obsidian' ? 'Obsidian Dark' : t === 'midnight' ? 'Midnight Blue' : 'GitHub Light'}
                </button>
              ))}
            </div>
          </div>

          <div className="setting-group">
            <label>Global Context / System Instructions</label>
            <textarea
              rows={3}
              value={globalContext}
              onChange={(e) => setGlobalContext(e.target.value)}
              placeholder="Standing instructions for every agent (e.g., preferred stack, coding style, language)..."
            />
          </div>

          <div className="setting-group">
            <label>
              <Terminal size={13} /> Detected Local CLI Tools
            </label>
            <div className="cli-grid">
              {Object.entries(detected).map(([name, path]) => (
                <div key={name} className={`cli-chip ${path ? 'found' : 'missing'}`}>
                  <span>{name}</span>
                  <span>{path ? 'Installed' : 'Not found'}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
