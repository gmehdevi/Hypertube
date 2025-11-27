export declare class TorrentService {
    private readonly logger;
    addTorrent(magnet: string): Promise<{
        magnet: string;
        status: string;
    }>;
    getTorrentFilePath(_hash: string): Promise<string | null>;
    enableSequentialDownload(_hash: string): Promise<boolean>;
}
