export function formatRupiah(amount: number): string {
  const rounded = Math.round(amount || 0);
  const abs = Math.abs(rounded).toLocaleString('id-ID');
  return rounded < 0 ? `-Rp ${abs}` : `Rp ${abs}`;
}

export function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function getTodayInputValue(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getCurrentMonthValue(): string {
  return getTodayInputValue().slice(0, 7);
}

export function getLocalTzOffsetMinutes(): number {
  // JS getTimezoneOffset returns UTC - local (e.g. -420 for WIB), so negate it
  return -new Date().getTimezoneOffset();
}

interface AndroidPosBridge {
  printPage?: () => void;
  saveFileBase64?: (filename: string, mimeType: string, base64Content: string) => void;
}

function getAndroidBridge(): AndroidPosBridge | undefined {
  return (window as unknown as { AndroidPosBridge?: AndroidPosBridge }).AndroidPosBridge;
}

export function triggerPrint() {
  const bridge = getAndroidBridge();
  if (bridge?.printPage) {
    bridge.printPage();
    return;
  }
  window.print();
}

export function downloadDataUrl(filename: string, dataUrl: string, mimeType: string) {
  const bridge = getAndroidBridge();
  if (bridge?.saveFileBase64 && dataUrl.includes(',')) {
    const base64 = dataUrl.split(',')[1];
    bridge.saveFileBase64(filename, mimeType, base64);
    return;
  }
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export function downloadTextFile(filename: string, content: string, mimeType: string) {
  const bridge = getAndroidBridge();
  if (bridge?.saveFileBase64) {
    const bytes = new TextEncoder().encode(content);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    bridge.saveFileBase64(filename, mimeType, btoa(binary));
    return;
  }
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const escapeCell = (val: string | number) => {
    const s = String(val ?? '');
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const lines = [
    headers.map(escapeCell).join(','),
    ...rows.map((r) => r.map(escapeCell).join(',')),
  ];
  downloadTextFile(filename, '\uFEFF' + lines.join('\n'), 'text/csv;charset=utf-8;');
}
