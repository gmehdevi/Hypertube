import { registerAs } from '@nestjs/config';

export default registerAs('database', () => ({
  host: process.env.POSTGRES_HOST ?? 'localhost',
  port: parseInt(process.env.POSTGRES_PORT ?? '5432', 10),
  user: process.env.POSTGRES_USER ?? 'hypertube',
  password: process.env.POSTGRES_PASSWORD ?? 'hypertube',
  name: process.env.POSTGRES_DB ?? 'hypertube',
  logging: process.env.TYPEORM_LOGGING === 'true',
}));
