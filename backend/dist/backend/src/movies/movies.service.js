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
exports.MoviesService = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
const movie_entity_1 = require("./entities/movie.entity");
let MoviesService = class MoviesService {
    constructor(moviesRepository) {
        this.moviesRepository = moviesRepository;
    }
    async create(dto) {
        const existing = await this.moviesRepository.findOne({
            where: [{ slug: dto.slug }, { title: dto.title }],
        });
        if (existing) {
            throw new common_1.ConflictException('Movie already exists');
        }
        const movie = this.moviesRepository.create(dto);
        return this.moviesRepository.save(movie);
    }
    async findAll(query) {
        const page = query.page || 1;
        const pageSize = query.pageSize || 20;
        const qb = this.moviesRepository.createQueryBuilder('movie');
        if (query.search) {
            qb.where('LOWER(movie.title) LIKE :search', { search: `%${query.search.toLowerCase()}%` });
        }
        qb.orderBy(`movie.${query.sortBy || 'title'}`, query.order || 'ASC');
        qb.skip((page - 1) * pageSize).take(pageSize);
        const [items, total] = await qb.getManyAndCount();
        return {
            items,
            page,
            pageSize,
            total,
            hasMore: page * pageSize < total,
        };
    }
    async findOne(id) {
        const movie = await this.moviesRepository.findOne({ where: { id } });
        if (!movie) {
            throw new common_1.NotFoundException('Movie not found');
        }
        return movie;
    }
};
exports.MoviesService = MoviesService;
exports.MoviesService = MoviesService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectRepository)(movie_entity_1.Movie)),
    __metadata("design:paramtypes", [typeorm_2.Repository])
], MoviesService);
//# sourceMappingURL=movies.service.js.map