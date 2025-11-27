"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.validationSchema = void 0;
const Joi = require("joi");
exports.validationSchema = Joi.object({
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
    GOOGLE_CLIENT_ID: Joi.string().allow(''),
    GOOGLE_CLIENT_SECRET: Joi.string().allow(''),
    MAIL_HOST: Joi.string().allow('').default('mail'),
    MAIL_PORT: Joi.number().allow(null).default(1025),
    MAIL_USER: Joi.string().allow(''),
    MAIL_PASSWORD: Joi.string().allow(''),
    MAIL_FROM: Joi.string().allow(''),
    OMDB_API_KEY: Joi.string().allow(''),
    OPEN_SUBTITLES_API_KEY: Joi.string().allow(''),
    QBITTORRENT_HOST: Joi.string().allow(''),
    QBITTORRENT_PORT: Joi.number().allow(null),
    QBITTORRENT_USERNAME: Joi.string().allow(''),
    QBITTORRENT_PASSWORD: Joi.string().allow(''),
    MOVIES_PATH: Joi.string().allow(''),
});
//# sourceMappingURL=validation.js.map