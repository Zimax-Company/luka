import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Download Luka for Android',
  description: 'Install the Luka finance app on your Android phone.',
};

// The APK is published as an asset on the latest GitHub Release of this repo,
// so shipping a new build is just a new release with a luka.apk asset.
const REPO = 'Zimax-Company/luka';
const APK_URL = `https://github.com/${REPO}/releases/latest/download/luka.apk`;

// Refresh the size/date shown at most every 10 minutes.
export const revalidate = 600;

async function apkInfo(): Promise<{ sizeMb: string; updated: string } | null> {
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
      next: { revalidate: 600 },
    });
    if (!res.ok) return null;
    const release = (await res.json()) as {
      published_at?: string;
      assets?: { name: string; size: number; updated_at: string }[];
    };
    const apk = release.assets?.find(a => a.name === 'luka.apk');
    if (!apk) return null;
    return {
      sizeMb: (apk.size / (1024 * 1024)).toFixed(0),
      updated: new Date(apk.updated_at).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'Africa/Lagos',
      }),
    };
  } catch {
    return null;
  }
}

export default async function DownloadPage() {
  const info = await apkInfo();
  return (
    <main className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-950 px-6 py-12">
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-gray-900 shadow-sm border border-gray-200 dark:border-gray-800 p-8 text-center">
        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-700 text-3xl font-bold text-white">
          L
        </div>
        <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">Luka for Android</h1>
        <p className="mt-2 text-gray-600 dark:text-gray-400">Track income, expenses and your business P&amp;L.</p>

        <a
          href={APK_URL}
          className="mt-6 inline-block w-full rounded-xl bg-emerald-700 px-6 py-3 font-semibold text-white hover:bg-emerald-800"
        >
          Download APK
        </a>
        {info ? (
          <p className="mt-3 text-sm text-gray-500">
            {info.sizeMb} MB · updated {info.updated}
          </p>
        ) : null}

        <div className="mt-8 text-left text-sm text-gray-600 dark:text-gray-400">
          <p className="font-semibold text-gray-800 dark:text-gray-200">Installing</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            <li>Open the downloaded <span className="font-mono">luka.apk</span>.</li>
            <li>If asked, allow your browser to install unknown apps.</li>
            <li>Tap <strong>Install</strong>.</li>
          </ol>
          <p className="mt-4 rounded-lg bg-amber-50 dark:bg-amber-950 p-3 text-amber-900 dark:text-amber-200">
            Installed Luka before 26 Dec 2026? Uninstall it first, then install this version (one time only).
            Your data is kept on the server; just sign in again.
          </p>
        </div>
      </div>
    </main>
  );
}
