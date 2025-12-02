import * as Joi from 'joi';

export const validationSchema = Joi.object({
  PORT: Joi.number().default(3000),
  NODE_ENV: Joi.string().valid('development', 'production', 'test').default('development'),
  POSTGRES_HOST: Joi.string().default('localhost'),
  POSTGRES_PORT: Joi.number().default(5432),
  POSTGRES_USER: Joi.string().default('hypertube'),
  POSTGRES_PASSWORD: Joi.string().default('hypertube'),
  POSTGRES_DB: Joi.string().default('hypertube'),
  JWT_SECRET: Joi.string().min(16).required(),
  JWT_EXPIRES_IN: Joi.string().default('3600s'),

  OAUTH42_CLIENT_ID: Joi.string().allow(''),
  OAUTH42_CLIENT_SECRET: Joi.string().allow(''),
  OAUTH42_CALLBACK_URL: Joi.string().uri().allow(''),
  GOOGLE_CLIENT_ID: Joi.string().allow(''),
  GOOGLE_CLIENT_SECRET: Joi.string().allow(''),
  GOOGLE_CALLBACK_URL: Joi.string().uri().allow(''),
  OAUTH_CLIENT_ID: Joi.string().allow(''),
  OAUTH_CLIENT_SECRET: Joi.string().allow(''),

  MAIL_HOST: Joi.string().allow('').default('localhost'),
  MAIL_PORT: Joi.number().allow(null).default(587),
  MAIL_SECURE: Joi.boolean().optional(),
  MAIL_USER: Joi.string().allow(''),
  MAIL_PASSWORD: Joi.string().allow(''),
  MAIL_FROM: Joi.string().allow(''),
  APP_URL: Joi.string().uri().allow(''),
  APP_ORIGIN: Joi.string().uri().allow(''),
  FRONTEND_URL: Joi.string().uri().allow(''),

  OMDB_API_KEY: Joi.string().allow(''),
  OPEN_SUBTITLES_API_KEY: Joi.string().allow(''),

  YTS_BASE_URL: Joi.string().uri().allow(''),
  QBITTORRENT_HOST: Joi.string().allow(''),
  QBITTORRENT_PORT: Joi.number().allow(null),
  QBITTORRENT_USERNAME: Joi.string().allow(''),
  QBITTORRENT_PASSWORD: Joi.string().allow(''),
  MOVIE_SOURCES: Joi.string().default('tmdb,archive'),
  INTERNET_ARCHIVE_COLLECTIONS: Joi.string().allow(''),
  MOVIES_PATH: Joi.string().allow(''),
});
