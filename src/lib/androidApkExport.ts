export const DEFAULT_PUBLIC_DEPLOY_URL =
  'https://ais-pre-eohf4b4ipexjamnacl4f3c-737734429243.asia-southeast1.run.app';

export interface ApkBuildStatusResponse {
  apkReady: boolean;
  apkFilename: string;
  apkSizeBytes: number;
  apkDownloadPath: string | null;
  androidProjectReady: boolean;
  localToolchainAvailable: boolean;
  cloudBuilderAvailable: boolean;
}

export function triggerFileDownload(url: string, filename: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export async function fetchApkBuildStatus(): Promise<ApkBuildStatusResponse | null> {
  try {
    const res = await fetch('/api/export/apk-status', {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    return (await res.json()) as ApkBuildStatusResponse;
  } catch {
    return null;
  }
}

export function downloadAndroidProjectZip(): void {
  triggerFileDownload('/api/export/android-project.zip', 'Vishal-Wave-Android-APK-Project.zip');
}

export async function generateAndDownloadAndroidApk(
  deployUrl: string,
  forceRebuild = false
): Promise<
  | { ok: true; filename: string; sizeBytes: number }
  | { ok: false; message: string; code?: string }
> {
  try {
    const cleanUrl = (deployUrl || '').trim() || DEFAULT_PUBLIC_DEPLOY_URL;
    const res = await fetch('/api/export/android-apk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deployUrl: cleanUrl, forceRebuild }),
      signal: AbortSignal.timeout(85000),
    });

    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || ct.includes('application/json')) {
      const errJson = (await res.json().catch(() => ({}))) as {
        error?: string;
        code?: string;
      };
      return {
        ok: false,
        code: errJson.code,
        message:
          errJson.error ||
          'Could not generate APK right now. Download the Android APK Project (.zip) or share the app publicly first.',
      };
    }

    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    triggerFileDownload(objUrl, 'Vishal-Wave-v3.0.0.apk');
    window.setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
    return { ok: true, filename: 'Vishal-Wave-v3.0.0.apk', sizeBytes: blob.size };
  } catch {
    return {
      ok: false,
      message: 'APK request timed out or network interrupted. Try downloading the Android APK Project (.zip).',
    };
  }
}
