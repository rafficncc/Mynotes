import { useEffect, useRef, useState, type ComponentType, type ReactNode, type Ref } from 'react';
import { Platform, View } from 'react-native';
import { WebView as RNWebView } from 'react-native-webview';
import type { PdfItem } from '../logic/pdfStatement';
import { PDFJS_LIB, PDFJS_WORKER } from '../vendor/pdfjs';

/**
 * Reads the text of a PDF on the phone with Mozilla pdf.js, run in a hidden WebView (an iframe on the web).
 * Nothing is uploaded. A locked PDF answers 'password' (or 'wrong' after a bad try).
 */

// The package's merged iOS/Android/Windows prop types resolve to `never`; these are the props used here.
type Web = { injectJavaScript: (js: string) => void };
const WebView = RNWebView as unknown as ComponentType<{ ref: Ref<Web>; source: { html: string; baseUrl: string }; originWhitelist: string[]; onMessage: (e: { nativeEvent: { data: string } }) => void; javaScriptEnabled: boolean }>;

export type PdfRead = { pages: PdfItem[][] } | { error: 'password' | 'wrong' | 'unreadable' };

const js = (s: string) => JSON.stringify(s).replace(/<\//g, '<\\/');
let html = '';
const page = () =>
  (html ||= `<!doctype html><meta charset="utf-8"><script type="module">
const send = (m) => (window.ReactNativeWebView ? window.ReactNativeWebView.postMessage(JSON.stringify(m)) : parent.postMessage(JSON.stringify(m), '*'));
const url = (s) => URL.createObjectURL(new Blob([s], { type: 'text/javascript' }));
try {
  const lib = await import(url(${js(PDFJS_LIB)}));
  lib.GlobalWorkerOptions.workerSrc = url(${js(PDFJS_WORKER)});
  window.readPdf = async (b64, password) => {
    try {
      const data = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const task = lib.getDocument({ data, password: password || undefined, isEvalSupported: false });
      const doc = await task.promise;
      const pages = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const tc = await (await doc.getPage(i)).getTextContent();
        pages.push(tc.items.filter((t) => t.str && t.str.trim()).map((t) => [t.str, Math.round(t.transform[4]), Math.round(t.transform[5]), Math.round(t.width)]));
      }
      task.destroy();
      send({ pages });
    } catch (e) {
      send({ error: e && e.name === 'PasswordException' ? (e.code === 2 ? 'wrong' : 'password') : 'unreadable' });
    }
  };
  send({ ready: true });
} catch (e) {
  send({ failed: String(e) });
}
</script>`);

/** `reader` must be rendered somewhere on the screen; `read` loads pdf.js on first use. */
export function usePdfReader(): { reader: ReactNode; read: (base64: string, password?: string) => Promise<PdfRead> } {
  const [on, setOn] = useState(false);
  const web = useRef<Web>(null);
  const frame = useRef<HTMLIFrameElement | null>(null);
  const ready = useRef<Promise<boolean> | null>(null);
  const onReady = useRef<(ok: boolean) => void>(() => {});
  const reply = useRef<(r: PdfRead) => void>(() => {});

  const onMessage = (raw: string) => {
    const m = JSON.parse(raw);
    if (m.ready || m.failed) onReady.current(!!m.ready);
    else reply.current(m);
  };

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const listen = (e: MessageEvent) => e.source === frame.current?.contentWindow && typeof e.data === 'string' && onMessage(e.data);
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, []);

  const read = async (base64: string, password = ''): Promise<PdfRead> => {
    // Load once; give up after 30 s so a WebView that cannot run pdf.js never leaves the screen waiting.
    ready.current ??= new Promise<boolean>((resolve) => {
      onReady.current = resolve;
      setTimeout(() => resolve(false), 30000);
      setOn(true);
    });
    if (!(await ready.current)) {
      ready.current = null;
      return { error: 'unreadable' };
    }
    return new Promise<PdfRead>((resolve) => {
      reply.current = resolve;
      if (Platform.OS === 'web') (frame.current?.contentWindow as unknown as { readPdf: (b: string, p: string) => void }).readPdf(base64, password);
      else web.current?.injectJavaScript(`window.readPdf(${JSON.stringify(base64)}, ${JSON.stringify(password)}); true;`);
    });
  };

  const reader = !on ? null : Platform.OS === 'web' ? (
    <iframe ref={frame} srcDoc={page()} style={{ display: 'none' }} title="PDF reader" />
  ) : (
    <View style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }} pointerEvents="none">
      <WebView ref={web} source={{ html: page(), baseUrl: 'https://familyfin.local/' }} originWhitelist={['*']} onMessage={(e) => onMessage(e.nativeEvent.data)} javaScriptEnabled />
    </View>
  );
  return { reader, read };
}
