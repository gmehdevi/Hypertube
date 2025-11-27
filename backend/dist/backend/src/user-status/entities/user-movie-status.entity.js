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
Object.defineProperty(exports, "__esModule", { value: true });
exports.UserMovieStatus = void 0;
const typeorm_1 = require("typeorm");
const user_entity_1 = require("../../users/entities/user.entity");
const movie_entity_1 = require("../../movies/entities/movie.entity");
let UserMovieStatus = class UserMovieStatus {
};
exports.UserMovieStatus = UserMovieStatus;
__decorate([
    (0, typeorm_1.PrimaryColumn)({ name: 'user_id', type: 'uuid' }),
    __metadata("design:type", String)
], UserMovieStatus.prototype, "userId", void 0);
__decorate([
    (0, typeorm_1.PrimaryColumn)({ name: 'movie_id', type: 'uuid' }),
    __metadata("design:type", String)
], UserMovieStatus.prototype, "movieId", void 0);
__decorate([
    (0, typeorm_1.ManyToOne)(() => user_entity_1.User, (user) => user.movieStatuses, { onDelete: 'CASCADE' }),
    (0, typeorm_1.JoinColumn)({ name: 'user_id' }),
    __metadata("design:type", user_entity_1.User)
], UserMovieStatus.prototype, "user", void 0);
__decorate([
    (0, typeorm_1.ManyToOne)(() => movie_entity_1.Movie, (movie) => movie.userStatuses, { onDelete: 'CASCADE' }),
    (0, typeorm_1.JoinColumn)({ name: 'movie_id' }),
    __metadata("design:type", movie_entity_1.Movie)
], UserMovieStatus.prototype, "movie", void 0);
__decorate([
    (0, typeorm_1.Column)({ default: false }),
    __metadata("design:type", Boolean)
], UserMovieStatus.prototype, "watched", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'progress_seconds', type: 'int', nullable: true }),
    __metadata("design:type", Object)
], UserMovieStatus.prototype, "progressSeconds", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'last_watched_at', type: 'timestamptz', nullable: true }),
    __metadata("design:type", Object)
], UserMovieStatus.prototype, "lastWatchedAt", void 0);
exports.UserMovieStatus = UserMovieStatus = __decorate([
    (0, typeorm_1.Entity)('user_movie_status')
], UserMovieStatus);
//# sourceMappingURL=user-movie-status.entity.js.map