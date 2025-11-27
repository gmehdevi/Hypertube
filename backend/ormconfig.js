"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
require("reflect-metadata");
const typeorm_1 = require("typeorm");
const dotenv = require("dotenv");
const database_config_1 = require("./src/config/database.config");
dotenv.config();
const db = (0, database_config_1.default)();
exports.default = new typeorm_1.DataSource({
    type: 'postgres',
    host: db.host,
    port: db.port,
    username: db.user,
    password: db.password,
    database: db.name,
    entities: ['src/**/*.entity.ts'],
    migrations: ['src/migrations/*.ts'],
    synchronize: false,
    logging: db.logging,
});
//# sourceMappingURL=ormconfig.js.map