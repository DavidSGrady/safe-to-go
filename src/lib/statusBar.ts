interface Native {
  Plugins?: { SystemBars?: { setStyle(o: { style: 'DARK' | 'LIGHT' }): Promise<void> } }
}

/** Phone app only: light or dark text in the phone's status bar. Does nothing in a browser. */
export function setStatusBar(onDark: boolean): void {
  const native = (window as unknown as { Capacitor?: Native }).Capacitor
  // Capacitor names the style after the background, not the text.
  void native?.Plugins?.SystemBars?.setStyle({ style: onDark ? 'DARK' : 'LIGHT' })?.catch(() => {})
}
