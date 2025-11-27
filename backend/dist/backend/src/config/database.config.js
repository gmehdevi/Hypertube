"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const config_1 = require("@nestjs/config");
exports.default = (0, config_1.registerAs)('database', () => {
    var _a, _b, _c, _d, _e;
    return ({
        host: (_a = process.env.POSTGRES_HOST) !== null && _a !== void 0 ? _a : 'localhost',
        port: parseInt((_b = process.env.POSTGRES_PORT) !== null && _b !== void 0 ? _b : '5432', 10),
        user: (_c = process.env.POSTGRES_USER) !== null && _c !== void 0 ? _c : 'hypertube',
        password: (_d = process.env.POSTGRES_PASSWORD) !== null && _d !== void 0 ? _d : 'hypertube',
        name: (_e = process.env.POSTGRES_DB) !== null && _e !== void 0 ? _e : 'hypertube',
        logging: process.env.TYPEORM_LOGGING === 'true' || process.env.NODE_ENV === 'development',
    });
});
//# sourceMappingURL=database.config.js.map