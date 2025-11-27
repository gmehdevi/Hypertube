"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const core_1 = require("@nestjs/core");
const common_1 = require("@nestjs/common");
const helmet_1 = require("helmet");
const app_module_1 = require("./app.module");
const config_1 = require("@nestjs/config");
async function bootstrap() {
    const app = await core_1.NestFactory.create(app_module_1.AppModule, {
        bufferLogs: true,
    });
    app.use((0, helmet_1.default)());
    app.enableCors({ origin: true, credentials: true });
    app.enableVersioning({
        type: common_1.VersioningType.URI,
        defaultVersion: '1',
    });
    app.useGlobalPipes(new common_1.ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
        transformOptions: { enableImplicitConversion: true },
    }));
    const configService = app.get(config_1.ConfigService);
    const port = configService.get('app.port', 3000);
    const nodeEnv = configService.get('app.nodeEnv', 'development');
    await app.listen(port);
    const logger = new common_1.Logger('Bootstrap');
    logger.log(`Hypertube backend running on port ${port} (${nodeEnv})`);
}
bootstrap();
//# sourceMappingURL=main.js.map