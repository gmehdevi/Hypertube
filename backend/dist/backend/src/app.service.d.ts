import { ConfigService } from '@nestjs/config';
export declare class AppService {
    private readonly configService;
    constructor(configService: ConfigService);
    getHealth(): {
        status: string;
        env: string | undefined;
        timestamp: string;
    };
}
