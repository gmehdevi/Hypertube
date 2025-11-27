"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var CleanupService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.CleanupService = void 0;
const common_1 = require("@nestjs/common");
const cron = require("node-cron");
const config_1 = require("@nestjs/config");
const fs = require("fs");
const path = require("path");
let CleanupService = CleanupService_1 = class CleanupService {
    constructor(configService) {
        this.configService = configService;
        this.logger = new common_1.Logger(CleanupService_1.name);
        this.moviesPath = this.configService.get('MOVIES_PATH', '/var/movies');
    }
    onModuleInit() {
        cron.schedule('0 3 * * *', () => this.handleCleanup());
    }
    async handleCleanup() {
        this.logger.log(`Cleanup job scanning ${this.moviesPath}`);
        try {
            const entries = await fs.promises.readdir(this.moviesPath, { withFileTypes: true });
            const now = Date.now();
            for (const entry of entries) {
                if (!entry.isFile())
                    continue;
                const fullPath = path.join(this.moviesPath, entry.name);
                const stat = await fs.promises.stat(fullPath);
                const ageDays = (now - stat.mtimeMs) / (1000 * 60 * 60 * 24);
                if (ageDays > 30) {
                    this.logger.debug(`Would remove stale file: ${fullPath}`);
                }
            }
        }
        catch (err) {
            this.logger.error('Cleanup job failed', err);
        }
    }
};
exports.CleanupService = CleanupService;
exports.CleanupService = CleanupService = CleanupService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [config_1.ConfigService])
], CleanupService);
//# sourceMappingURL=cleanup.service.js.map