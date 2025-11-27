"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var TorrentService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.TorrentService = void 0;
const common_1 = require("@nestjs/common");
let TorrentService = TorrentService_1 = class TorrentService {
    constructor() {
        this.logger = new common_1.Logger(TorrentService_1.name);
    }
    async addTorrent(magnet) {
        this.logger.log(`Received torrent add request for magnet: ${magnet}`);
        return { magnet, status: 'queued' };
    }
    async getTorrentFilePath(_hash) {
        return null;
    }
    async enableSequentialDownload(_hash) {
        return true;
    }
};
exports.TorrentService = TorrentService;
exports.TorrentService = TorrentService = TorrentService_1 = __decorate([
    (0, common_1.Injectable)()
], TorrentService);
//# sourceMappingURL=torrent.service.js.map