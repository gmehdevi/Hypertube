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
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.UserStatusService = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
const user_movie_status_entity_1 = require("./entities/user-movie-status.entity");
let UserStatusService = class UserStatusService {
    constructor(statusRepository) {
        this.statusRepository = statusRepository;
    }
    async upsert(user, dto) {
        var _a, _b;
        let status = await this.statusRepository.findOne({
            where: { userId: user.id, movieId: dto.movieId },
        });
        if (!status) {
            status = this.statusRepository.create({
                userId: user.id,
                movieId: dto.movieId,
            });
        }
        status.watched = (_b = (_a = dto.watched) !== null && _a !== void 0 ? _a : status.watched) !== null && _b !== void 0 ? _b : false;
        if (dto.progressSeconds !== undefined) {
            status.progressSeconds = dto.progressSeconds;
        }
        status.lastWatchedAt = new Date();
        return this.statusRepository.save(status);
    }
    async forUserAndMovie(userId, movieId) {
        return this.statusRepository.findOne({ where: { userId, movieId } });
    }
};
exports.UserStatusService = UserStatusService;
exports.UserStatusService = UserStatusService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectRepository)(user_movie_status_entity_1.UserMovieStatus)),
    __metadata("design:paramtypes", [typeorm_2.Repository])
], UserStatusService);
//# sourceMappingURL=user-status.service.js.map