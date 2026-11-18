import type { BrowserWindow, IpcMainEvent, IpcMainInvokeEvent, WebContents } from 'electron';
import type { WindowType } from '../shared/types';

const windows = new WeakMap<WebContents, { role: WindowType; url: string }>();

export function secureWindow(win: BrowserWindow, role: WindowType, url: string): void {
  const contents = win.webContents;
  windows.set(contents, { role, url: new URL(url).href });
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-frame-navigate', (event) => event.preventDefault());
  contents.on('will-redirect', (event) => event.preventDefault());
  contents.on('will-attach-webview', (event) => event.preventDefault());
}

export function isTrustedSender(event: IpcMainInvokeEvent | IpcMainEvent, ...roles: WindowType[]): boolean {
  const { sender, senderFrame } = event;
  const entry = windows.get(sender);
  return !!entry && roles.includes(entry.role) && !!senderFrame &&
    !sender.isDestroyed() && senderFrame === sender.mainFrame && senderFrame.url === entry.url;
}

export function requireSender(event: IpcMainInvokeEvent | IpcMainEvent, ...roles: WindowType[]): void {
  if (!isTrustedSender(event, ...roles)) throw new Error('IPC sender denied');
}
