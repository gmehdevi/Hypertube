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
exports.UsersService = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const typeorm_2 = require("typeorm");
const user_entity_1 = require("./entities/user.entity");
const password_util_1 = require("../common/utils/password.util");
let UsersService = class UsersService {
    constructor(usersRepository) {
        this.usersRepository = usersRepository;
    }
    async create(payload) {
        const existing = await this.usersRepository.findOne({
            where: [{ email: payload.email }, { username: payload.username }],
            withDeleted: false,
        });
        if (existing) {
            throw new common_1.ConflictException('User with same email or username already exists');
        }
        const passwordHash = await (0, password_util_1.hashPassword)(payload.password);
        const user = this.usersRepository.create({
            ...payload,
            passwordHash,
        });
        return this.usersRepository.save(user);
    }
    async findAll() {
        return this.usersRepository.find({ order: { username: 'ASC' } });
    }
    async findById(id) {
        return this.usersRepository.findOne({ where: { id } });
    }
    async findPublicById(id) {
        const user = await this.findById(id);
        if (!user) {
            throw new common_1.NotFoundException('User not found');
        }
        return this.sanitize(user);
    }
    async findByEmailOrUsername(identifier, includePassword = false) {
        const qb = this.usersRepository.createQueryBuilder('user');
        qb.where('user.email = :identifier OR user.username = :identifier', { identifier });
        if (includePassword) {
            qb.addSelect('user.passwordHash');
        }
        return qb.getOne();
    }
    async update(id, payload) {
        const user = await this.usersRepository.findOne({ where: { id } });
        if (!user) {
            throw new common_1.NotFoundException('User not found');
        }
        if (payload.username && payload.username !== user.username) {
            const existing = await this.usersRepository.findOne({ where: { username: payload.username } });
            if (existing && existing.id !== id) {
                throw new common_1.ConflictException('Username already in use');
            }
        }
        if (payload.email && payload.email !== user.email) {
            const existing = await this.usersRepository.findOne({ where: { email: payload.email } });
            if (existing && existing.id !== id) {
                throw new common_1.ConflictException('Email already in use');
            }
        }
        const { password, ...rest } = payload;
        if (password) {
            user.passwordHash = await (0, password_util_1.hashPassword)(password);
        }
        Object.assign(user, rest);
        return this.usersRepository.save(user);
    }
    sanitize(user) {
        const { passwordHash, passwordResetToken, passwordResetExpires, ...rest } = user;
        return rest;
    }
};
exports.UsersService = UsersService;
exports.UsersService = UsersService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, typeorm_1.InjectRepository)(user_entity_1.User)),
    __metadata("design:paramtypes", [typeorm_2.Repository])
], UsersService);
//# sourceMappingURL=users.service.js.map