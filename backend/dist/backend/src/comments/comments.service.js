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
exports.CommentsService = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
const comment_entity_1 = require("./entities/comment.entity");
const movie_entity_1 = require("../movies/entities/movie.entity");
let CommentsService = class CommentsService {
    constructor(commentsRepository, moviesRepository) {
        this.commentsRepository = commentsRepository;
        this.moviesRepository = moviesRepository;
    }
    async create(dto, author) {
        const movie = await this.moviesRepository.findOne({ where: { id: dto.movieId } });
        if (!movie) {
            throw new common_1.NotFoundException('Movie not found');
        }
        const comment = this.commentsRepository.create({
            content: dto.content,
            movie,
            author,
        });
        const saved = await this.commentsRepository.save(comment);
        await this.moviesRepository.increment({ id: movie.id }, 'commentCount', 1);
        return saved;
    }
    async findLatest(limit = 50) {
        return this.commentsRepository.find({
            order: { createdAt: 'DESC' },
            take: limit,
            relations: ['movie'],
        });
    }
    async findOne(id) {
        const comment = await this.commentsRepository.findOne({ where: { id }, relations: ['movie'] });
        if (!comment) {
            throw new common_1.NotFoundException('Comment not found');
        }
        return comment;
    }
    async update(id, dto, user) {
        const comment = await this.findOne(id);
        if (comment.author.id !== user.id) {
            throw new common_1.ForbiddenException();
        }
        comment.content = dto.content;
        return this.commentsRepository.save(comment);
    }
    async remove(id, user) {
        const comment = await this.findOne(id);
        if (comment.author.id !== user.id) {
            throw new common_1.ForbiddenException();
        }
        await this.commentsRepository.delete(id);
        await this.moviesRepository.decrement({ id: comment.movie.id }, 'commentCount', 1);
    }
};
exports.CommentsService = CommentsService;
exports.CommentsService = CommentsService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectRepository)(comment_entity_1.Comment)),
    __param(1, (0, typeorm_1.InjectRepository)(movie_entity_1.Movie)),
    __metadata("design:paramtypes", [typeorm_2.Repository,
        typeorm_2.Repository])
], CommentsService);
//# sourceMappingURL=comments.service.js.map