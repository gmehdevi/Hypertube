import * as fs from 'fs';
import * as path from 'path';

type TorrentFileLike = {
	name: string;
	size: number;
	progress?: number;
};

type GetFilesFn = (hash: string) => Promise<any[]>;

export async function probePlayableFile(
	hash: string,
	moviesPath: string,
	getFiles: GetFilesFn,
): Promise<{ ready: boolean; path?: string }> {
	try {
		const files = await getFiles(hash);
		if (!files || files.length === 0) {
			return { ready: false };
		}

		const target = selectTargetFile(files);
		if (!target) {
			return { ready: false };
		}

		const filePath = path.join(moviesPath, target.name);
		const progress =
			typeof (target as any).progress === 'number'
				? (target as any).progress
				: 0;
		const downloadedBytes = Math.floor(progress * target.size);
		// Treat a file as playable as soon as either:
		// - it has reached a minimum number of bytes, or
		// - it is essentially fully downloaded (progress ≥ 99%), which
		//   ensures small videos (< 4MB) are never stuck in "not ready".
		const minSizeBytes = 4 * 1024 * 1024;
		const fullyDownloaded =
			target.size > 0 &&
			progress >= 0.99 &&
			downloadedBytes >= target.size * 0.95;

		let exists = false;
		let sizeOnDisk = 0;
		try {
			const stat = await fs.promises.stat(filePath);
			exists = stat.isFile();
			sizeOnDisk = stat.size;
		} catch {
			exists = false;
		}

		const meetsSize = sizeOnDisk >= minSizeBytes;
		const ready = exists && (downloadedBytes >= minSizeBytes || fullyDownloaded || meetsSize);
		return ready ? { ready: true, path: filePath } : { ready: false };
	} catch (err: any) {
		return { ready: false };
	}
}

export async function waitForPlayableFile(
	hash: string,
	attempts: number,
	moviesPath: string,
	getFiles: GetFilesFn,
): Promise<string | null> {
	const minSizeBytes = 1 * 1024 * 1024;
	for (let i = 0; i < attempts; i++) {
		let files: any[] = [];
		try {
			files = await getFiles(hash);
		} catch (err: any) {
		}
		if (!files || files.length === 0) {
		} else {
			const target = selectTargetFile(files);
			if (target) {
				const filePath = path.join(moviesPath, target.name);
				const progress =
					typeof (target as any).progress === 'number'
						? (target as any).progress
						: 0;
				const downloadedBytes = Math.floor(progress * target.size);
				let exists = false;
				let sizeOnDisk = 0;
				try {
					const stat = await fs.promises.stat(filePath);
					exists = stat.isFile();
					sizeOnDisk = stat.size;
				} catch {
					exists = false;
				}
				const ok = exists && (downloadedBytes >= minSizeBytes || sizeOnDisk >= minSizeBytes);
				if (ok) {
					return filePath;
				}
			}
		}
		await new Promise((resolve) => setTimeout(resolve, 2000));
	}
	return null;
}

function selectTargetFile(
	files: any[],
): TorrentFileLike | null {
	if (!files || files.length === 0) return null;

	const videoFiles = files.filter((f: any) =>
		/\.(mp4|mkv|avi|mov|webm)$/i.test(f.name),
	);
	const candidates = videoFiles.length > 0 ? videoFiles : files;
	const target = candidates.sort(
		(a: TorrentFileLike, b: TorrentFileLike) => b.size - a.size,
	)[0];

	if (!target) return null;
	return target;
}
