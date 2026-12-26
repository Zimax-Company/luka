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
            <li>Tap <strong>Install</strong> (or <strong>Update</strong> if Luka is already installed). Your data stays.</li>
          </ol>
        </div>
      </div>
    </main>
  );
}
