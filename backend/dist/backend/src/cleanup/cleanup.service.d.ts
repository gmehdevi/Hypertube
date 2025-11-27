import { OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
export declare class CleanupService implements OnModuleInit {
    private readonly configService;
    private readonly logger;
    private readonly moviesPath;
    constructor(configService: ConfigService);
    onModuleInit(): void;
    handleCleanup(): Promise<void>;
}
