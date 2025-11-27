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
exports.Movie = void 0;
const typeorm_1 = require("typeorm");
const comment_entity_1 = require("../../comments/entities/comment.entity");
const user_movie_status_entity_1 = require("../../user-status/entities/user-movie-status.entity");
let Movie = class Movie {
};
exports.Movie = Movie;
__decorate([
    (0, typeorm_1.PrimaryGeneratedColumn)('uuid'),
    __metadata("design:type", String)
], Movie.prototype, "id", void 0);
__decorate([
    (0, typeorm_1.Column)(),
    __metadata("design:type", String)
], Movie.prototype, "title", void 0);
__decorate([
    (0, typeorm_1.Column)({ unique: true }),
    __metadata("design:type", String)
], Movie.prototype, "slug", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'int', nullable: true }),
    __metadata("design:type", Number)
], Movie.prototype, "year", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'decimal', precision: 3, scale: 1, nullable: true }),
    __metadata("design:type", Number)
], Movie.prototype, "rating", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'runtime_minutes', type: 'int', nullable: true }),
    __metadata("design:type", Number)
], Movie.prototype, "runtimeMinutes", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'duration_seconds', type: 'int', nullable: true }),
    __metadata("design:type", Number)
], Movie.prototype, "durationSeconds", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'imdb_id', type: 'varchar', nullable: true }),
    __metadata("design:type", String)
], Movie.prototype, "imdbId", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'poster_url', type: 'text', nullable: true }),
    __metadata("design:type", String)
], Movie.prototype, "posterUrl", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'backdrop_url', type: 'text', nullable: true }),
    __metadata("design:type", String)
], Movie.prototype, "backdropUrl", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'text', nullable: true }),
    __metadata("design:type", String)
], Movie.prototype, "synopsis", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'text', array: true, nullable: true }),
    __metadata("design:type", Array)
], Movie.prototype, "genres", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'text', array: true, nullable: true }),
    __metadata("design:type", Array)
], Movie.prototype, "languages", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'jsonb', nullable: true }),
    __metadata("design:type", Array)
], Movie.prototype, "sources", void 0);
__decorate([
    (0, typeorm_1.Column)({ type: 'jsonb', nullable: true }),
    __metadata("design:type", Array)
], Movie.prototype, "torrents", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'subtitle_languages', type: 'text', array: true, nullable: true }),
    __metadata("design:type", Array)
], Movie.prototype, "subtitleLanguages", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'storage_path', type: 'text', nullable: true }),
    __metadata("design:type", String)
], Movie.prototype, "storagePath", void 0);
__decorate([
    (0, typeorm_1.Column)({ name: 'comment_count', type: 'int', default: 0 }),
    __metadata("design:type", Number)
], Movie.prototype, "commentCount", void 0);
__decorate([
    (0, typeorm_1.CreateDateColumn)({ name: 'created_at' }),
    __metadata("design:type", Date)
], Movie.prototype, "createdAt", void 0);
__decorate([
    (0, typeorm_1.UpdateDateColumn)({ name: 'updated_at' }),
    __metadata("design:type", Date)
], Movie.prototype, "updatedAt", void 0);
__decorate([
    (0, typeorm_1.OneToMany)(() => comment_entity_1.Comment, (comment) => comment.movie),
    __metadata("design:type", Array)
], Movie.prototype, "comments", void 0);
__decorate([
    (0, typeorm_1.OneToMany)(() => user_movie_status_entity_1.UserMovieStatus, (status) => status.movie),
    __metadata("design:type", Array)
], Movie.prototype, "userStatuses", void 0);
exports.Movie = Movie = __decorate([
    (0, typeorm_1.Entity)('movies')
], Movie);
//# sourceMappingURL=movie.entity.js.map