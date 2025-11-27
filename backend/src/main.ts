import { NestFactory } from '@nestjs/core';
import { Logger, ValidationPipe, VersioningType } from '@nestjs/common';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import * as path from 'path';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
  });

  const configService = app.get(ConfigService);
  const nodeEnv = configService.get<string>('app.nodeEnv', 'development');
  const origins =
    (configService.get<string>('APP_ORIGIN') ||
      configService.get<string>('FRONTEND_URL') ||
      'http://localhost:5173,http://127.0.0.1:5173')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean);

  app.use(
    helmet({
      // Allow frontend (different origin) to fetch assets like favicon during OAuth callbacks
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      crossOriginEmbedderPolicy: false,
    }),
  );
  // Explicit CORP header for all responses (covers 404s like /favicon.ico)
  app.use((_req, res, next) => {
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    next();
  });

  app.enableCors({
    origin: nodeEnv === 'production' ? origins : true,
    credentials: true,
    methods: '*',
    allowedHeaders: '*',
  });


  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: '1',
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  app.useStaticAssets(path.join(process.cwd(), 'uploads'), {
    prefix: '/uploads/',
  });
  app.useGlobalFilters(new AllExceptionsFilter());

  const port = configService.get<number>('app.port', 3000);
  await app.listen(port);
  const logger = new Logger('Bootstrap');
  logger.log(`Hypertube backend running on port ${port} (${nodeEnv})`);
}

bootstrap();
