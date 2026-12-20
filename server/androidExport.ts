import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';

const execFileAsync = promisify(execFile);

export const DEFAULT_DEPLOY_ORIGIN =
  'https://ais-pre-eohf4b4ipexjamnacl4f3c-737734429243.asia-southeast1.run.app';
export const APK_OUTPUT_FILENAME = 'Vishal-Wave-v3.0.0.apk';

const ROOT_DIR = process.cwd();
export const ANDROID_PROJECT_DIR = path.join(ROOT_DIR, 'android-apk');
export const DOWNLOADS_DIR = path.join(ROOT_DIR, 'public', 'downloads');
export const SAVED_APK_PATH = path.join(DOWNLOADS_DIR, APK_OUTPUT_FILENAME);
export const ROOT_APK_PATH = path.join(ROOT_DIR, APK_OUTPUT_FILENAME);

interface ZipEntryInput {
  name: string;
  data: Buffer;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function buildZipBuffer(entries: ZipEntryInput[]): Buffer {
  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const cleanName = entry.name.replace(/^\/+/, '').replace(/\\/g, '/');
    const nameBuf = Buffer.from(cleanName, 'utf8');
    const raw = entry.data;
    const compressed = zlib.deflateRawSync(raw);
    const useDeflate = compressed.length < raw.length;
    const payload = useDeflate ? compressed : raw;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(raw);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localChunks.push(localHeader, nameBuf, payload);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralChunks.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDir = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, centralDir, eocd]);
}

function isSafePublicHttpsUrl(rawUrl: string): { ok: true; origin: string; host: string } | { ok: false; error: string } {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') {
      return { ok: false, error: 'Deploy URL must use https:// so Android Trusted Web Activity can package it.' };
    }
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      net.isIP(host) !== 0
    ) {
      return { ok: false, error: 'Private or local IP hosts cannot be packaged into a public Android APK.' };
    }
    return { ok: true, origin: parsed.origin, host };
  } catch {
    return { ok: false, error: 'Invalid HTTPS URL.' };
  }
}

async function collectFilesRecursive(dir: string, baseRel: string, out: ZipEntryInput[]): Promise<void> {
  const items = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const item of items) {
    const abs = path.join(dir, item.name);
    const rel = path.posix.join(baseRel, item.name);
    if (item.isDirectory()) {
      await collectFilesRecursive(abs, rel, out);
    } else if (item.isFile()) {
      const data = await fs.readFile(abs);
      out.push({ name: rel, data });
    }
  }
}

export async function createAndroidProjectZip(): Promise<Buffer> {
  const entries: ZipEntryInput[] = [];
  await collectFilesRecursive(ANDROID_PROJECT_DIR, 'vishal-wave-android-apk', entries);

  const extraFiles: Array<{ src: string; dest: string }> = [
    { src: path.join(ROOT_DIR, 'twa-manifest.json'), dest: 'vishal-wave-android-apk/twa-manifest.json' },
    { src: path.join(ROOT_DIR, 'public', 'pwa-192x192.png'), dest: 'vishal-wave-android-apk/icons/pwa-192x192.png' },
    { src: path.join(ROOT_DIR, 'public', 'pwa-512x512.png'), dest: 'vishal-wave-android-apk/icons/pwa-512x512.png' },
    { src: path.join(ROOT_DIR, 'public', 'pwa-maskable-512x512.png'), dest: 'vishal-wave-android-apk/icons/pwa-maskable-512x512.png' },
    { src: path.join(ROOT_DIR, 'public', 'uptodown', 'build-uptodown-apk.sh'), dest: 'vishal-wave-android-apk/build-uptodown-apk.sh' },
    { src: path.join(ROOT_DIR, 'public', 'uptodown', 'AndroidManifest-background-patch.xml'), dest: 'vishal-wave-android-apk/AndroidManifest-background-patch.xml' },
  ];

  for (const f of extraFiles) {
    try {
      const data = await fs.readFile(f.src);
      entries.push({ name: f.dest, data });
    } catch {
      // Skip optional file if missing
    }
  }

  return buildZipBuffer(entries);
}

export async function resolveExistingApkPath(): Promise<{ path: string; sizeBytes: number } | null> {
  for (const candidate of [SAVED_APK_PATH, ROOT_APK_PATH]) {
    try {
      const stat = await fs.stat(candidate);
      if (stat.isFile() && stat.size > 10000) {
        return { path: candidate, sizeBytes: stat.size };
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

export async function getApkBuildStatus(): Promise<{
  apkReady: boolean;
  apkFilename: string;
  apkSizeBytes: number;
  apkDownloadPath: string | null;
  androidProjectReady: boolean;
  localToolchainAvailable: boolean;
  cloudBuilderAvailable: boolean;
}> {
  const existing = await resolveExistingApkPath();
  const apkReady = Boolean(existing);
  const apkSizeBytes = existing?.sizeBytes ?? 0;

  let androidProjectReady = false;
  try {
    const gradlewStat = await fs.stat(path.join(ANDROID_PROJECT_DIR, 'app', 'build.gradle'));
    androidProjectReady = gradlewStat.isFile();
  } catch {
    androidProjectReady = false;
  }

  let localToolchainAvailable = false;
  try {
    await execFileAsync('which', ['java'], { timeout: 2000 });
    localToolchainAvailable = true;
  } catch {
    localToolchainAvailable = false;
  }

  return {
    apkReady,
    apkFilename: APK_OUTPUT_FILENAME,
    apkSizeBytes,
    apkDownloadPath: apkReady ? `/downloads/${APK_OUTPUT_FILENAME}` : null,
    androidProjectReady,
    localToolchainAvailable,
    cloudBuilderAvailable: true,
  };
}

export async function generateSignedApkViaCloudBuilder(deployUrl: string): Promise<
  | { ok: true; apkPath: string; sizeBytes: number }
  | { ok: false; status: number; code: string; message: string }
> {
  const checked = isSafePublicHttpsUrl(deployUrl);
  if (!checked.ok) {
    return { ok: false, status: 400, code: 'INVALID_DEPLOY_URL', message: checked.error };
  }

  const manifestUrl = `${checked.origin}/manifest.json`;

  // Verify that the URL is publicly reachable and returns real PWA manifest JSON (not 404 or AI Studio login HTML)
  try {
    const probe = await fetch(manifestUrl, {
      headers: { Accept: 'application/manifest+json, application/json' },
      signal: AbortSignal.timeout(7500),
    });
    const contentType = (probe.headers.get('content-type') || '').toLowerCase();
    if (!probe.ok) {
      return {
        ok: false,
        status: 409,
        code: 'APP_NOT_SHARED_PUBLICLY',
        message: `Your URL (${manifestUrl}) returned HTTP ${probe.status}. Click Share/Publish in AI Studio first so Cloud APK builder can package it, or download the Android APK Project (.zip) right now.`,
      };
    }
    const text = await probe.text();
    if (!contentType.includes('json') && text.trim().startsWith('<')) {
      return {
        ok: false,
        status: 409,
        code: 'APP_URL_AUTH_PROTECTED',
        message: `This URL requires AI Studio login and is not public yet. Click Share to get a public Shared URL, then paste it here to build your signed .apk (or download the Android APK Project .zip).`,
      };
    }
    JSON.parse(text);
  } catch {
    return {
      ok: false,
      status: 409,
      code: 'MANIFEST_UNREACHABLE',
      message: `Could not verify public manifest at ${manifestUrl}. Share/deploy the app publicly first, or download the ready-to-build Android APK Project (.zip).`,
    };
  }

  const payload = {
    additionalTrustedOrigins: [],
    appVersion: '3.0.0',
    appVersionCode: 3,
    backgroundColor: '#080B14',
    display: 'standalone',
    enableNotifications: true,
    enableSiteSettingsShortcut: true,
    fallbackType: 'customtabs',
    features: {
      locationDelegation: { enabled: false },
      playBilling: { enabled: false },
    },
    host: checked.origin,
    iconUrl: `${checked.origin}/pwa-512x512.png`,
    includeSourceCode: false,
    isChromeOSOnly: false,
    launcherName: 'Vishal Wave',
    maskableIconUrl: `${checked.origin}/pwa-maskable-512x512.png`,
    minSdkVersion: 23,
    monochromeIconUrl: `${checked.origin}/pwa-maskable-512x512.png`,
    name: 'Vishal Wave',
    navigationColor: '#080B14',
    navigationColorDark: '#080B14',
    navigationDividerColor: '#080B14',
    navigationDividerColorDark: '#080B14',
    orientation: 'portrait',
    packageId: 'com.vishalwave.music',
    pwaUrl: `${checked.origin}/`,
    shortcuts: [],
    signingMode: 'new',
    signing: {
      file: null,
      alias: 'vishalwave',
      fullName: 'Vishal Nyk',
      organization: 'Vishal Wave',
      organizationalUnit: 'Mobile',
      countryCode: 'IN',
    },
    splashScreenFadeOutDuration: 350,
    startUrl: '/',
    themeColor: '#080B14',
    themeColorDark: '#080B14',
    webManifestUrl: manifestUrl,
    targetSdkVersion: 34,
  };

  try {
    const enqueueRes = await fetch('https://pwabuilder-cloudapk.azurewebsites.net/enqueuePackageJob', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'platform-identifier': 'ServerUI',
        'platform-identifier-version': '1.0.0',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    });

    if (!enqueueRes.ok) {
      return {
        ok: false,
        status: 502,
        code: 'CLOUD_APK_ENQUEUE_FAILED',
        message: 'Cloud APK build queue is temporarily busy. Download the Android APK Project (.zip) or retry shortly.',
      };
    }

    const jobInfo = (await enqueueRes.json()) as { id?: string; accessToken?: string };
    if (!jobInfo.id || !jobInfo.accessToken) {
      return {
        ok: false,
        status: 502,
        code: 'CLOUD_APK_JOB_INVALID',
        message: 'Unexpected response from Cloud APK builder. Please download the Android APK Project (.zip).',
      };
    }

    let succeeded = false;
    for (let attempt = 0; attempt < 28; attempt++) {
      await new Promise((r) => setTimeout(r, 2500));
      const statusRes = await fetch(
        `https://pwabuilder-cloudapk.azurewebsites.net/getPackageJob?id=${encodeURIComponent(jobInfo.id)}`,
        {
          headers: { Authorization: `Bearer ${jobInfo.accessToken}` },
          signal: AbortSignal.timeout(10000),
        }
      ).catch(() => null);
      if (!statusRes?.ok) continue;
      const statusJson = (await statusRes.json()) as { status?: string; error?: string };
      const st = (statusJson.status || '').toLowerCase();
      if (st === 'succeeded' || st === 'completed') {
        succeeded = true;
        break;
      }
      if (st === 'failed') {
        return {
          ok: false,
          status: 502,
          code: 'CLOUD_APK_BUILD_FAILED',
          message: statusJson.error || 'Cloud APK build failed. Use the Android APK Project (.zip) with Android Studio or Bubblewrap.',
        };
      }
    }

    if (!succeeded) {
      return {
        ok: false,
        status: 504,
        code: 'CLOUD_APK_TIMEOUT',
        message: 'Cloud APK build timed out. Download the Android APK Project (.zip) to build locally anytime.',
      };
    }

    const zipRes = await fetch(
      `https://pwabuilder-cloudapk.azurewebsites.net/downloadPackageZip?id=${encodeURIComponent(jobInfo.id)}`,
      {
        headers: { Authorization: `Bearer ${jobInfo.accessToken}` },
        signal: AbortSignal.timeout(30000),
      }
    );
    if (!zipRes.ok) {
      return {
        ok: false,
        status: 502,
        code: 'CLOUD_APK_DOWNLOAD_FAILED',
        message: 'Could not download compiled APK archive.',
      };
    }

    const zipBuffer = Buffer.from(await zipRes.arrayBuffer());
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'vw-apk-'));
    const tmpZip = path.join(tmpDir, 'package.zip');
    try {
      await fs.writeFile(tmpZip, zipBuffer);
      await execFileAsync('unzip', ['-o', tmpZip, '-d', tmpDir], { timeout: 15000 });
      const files = await fs.readdir(tmpDir, { recursive: true });
      const apkRel = files.find((f) => typeof f === 'string' && f.toLowerCase().endsWith('.apk'));
      if (!apkRel || typeof apkRel !== 'string') {
        return {
          ok: false,
          status: 502,
          code: 'APK_NOT_IN_ARCHIVE',
          message: 'Cloud package archive did not contain a compiled .apk binary.',
        };
      }
      await fs.mkdir(DOWNLOADS_DIR, { recursive: true });
      const apkBytes = await fs.readFile(path.join(tmpDir, apkRel));
      await fs.writeFile(SAVED_APK_PATH, apkBytes);
      return { ok: true, apkPath: SAVED_APK_PATH, sizeBytes: apkBytes.length };
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
    }
  } catch {
    return {
      ok: false,
      status: 502,
      code: 'CLOUD_APK_ERROR',
      message: 'Cloud APK builder unavailable right now. Download the ready-to-build Android APK Project (.zip).',
    };
  }
}
