import React, { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, RotateCw, Bug, Globe } from 'lucide-react';

export interface BrowserHandle {
  navigate: (url: string) => void;
  inspect: () => Promise<string>;
}

export const BrowserPane = forwardRef<BrowserHandle>((_props, ref) => {
  const [urlInput, setUrlInput] = useState('http://localhost:5173');
  const [currentUrl, setCurrentUrl] = useState('http://localhost:5173');
  const webviewRef = useRef<any>(null);

  const navigate = (rawUrl: string) => {
    const trimmed = rawUrl.trim();
    const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
    setUrlInput(normalized);
    setCurrentUrl(normalized);
    if (webviewRef.current && webviewRef.current.src !== normalized) {
      webviewRef.current.src = normalized;
    }
  };

  useImperativeHandle(ref, () => ({
    navigate,
    inspect: async () => {
      const wv = webviewRef.current;
      if (!wv) return 'Browser webview not mounted.';
      try {
        const result = await wv.executeJavaScript(
          `JSON.stringify({ url: location.href, title: document.title, text: (document.body?.innerText || '').slice(0, 3000) })`
        );
        return result;
      } catch (err: any) {
        return `Inspect failed: ${err?.message || err}`;
      }
    },
  }));

  return (
    <div className="browser-pane">
      <div className="browser-bar">
        <button className="icon-btn" onClick={() => webviewRef.current?.goBack()} title="Back">
          <ArrowLeft size={14} />
        </button>
        <button className="icon-btn" onClick={() => webviewRef.current?.goForward()} title="Forward">
          <ArrowRight size={14} />
        </button>
        <button className="icon-btn" onClick={() => webviewRef.current?.reload()} title="Reload">
          <RotateCw size={14} />
        </button>
        <form
          className="url-form"
          onSubmit={(e) => {
            e.preventDefault();
            navigate(urlInput);
          }}
        >
          <Globe size={13} className="muted-icon" />
          <input
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="http://localhost:5173"
          />
        </form>
        <button className="mini-btn" onClick={() => navigate('http://localhost:5173')}>
          :5173
        </button>
        <button className="mini-btn" onClick={() => navigate('http://localhost:3000')}>
          :3000
        </button>
        <button className="icon-btn" onClick={() => webviewRef.current?.openDevTools()} title="Open DevTools">
          <Bug size={14} />
        </button>
      </div>
      <div className="webview-wrap">
        {React.createElement('webview', {
          ref: webviewRef,
          src: currentUrl,
          className: 'browser-webview',
        })}
      </div>
    </div>
  );
});
