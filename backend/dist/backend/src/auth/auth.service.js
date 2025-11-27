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
exports.AuthService = void 0;
const common_1 = require("@nestjs/common");
const jwt_1 = require("@nestjs/jwt");
const users_service_1 = require("../users/users.service");
const password_util_1 = require("../common/utils/password.util");
let AuthService = class AuthService {
    constructor(usersService, jwtService) {
        this.usersService = usersService;
        this.jwtService = jwtService;
    }
    async register(dto) {
        const user = await this.usersService.create(dto);
        return this.generateToken(user);
    }
    async validateUser(usernameOrEmail, pass) {
        const user = await this.usersService.findByEmailOrUsername(usernameOrEmail, true);
        if (!user || !user.passwordHash) {
            throw new common_1.UnauthorizedException('Invalid credentials');
        }
        const isValid = await (0, password_util_1.verifyPassword)(pass, user.passwordHash);
        if (!isValid) {
            throw new common_1.UnauthorizedException('Invalid credentials');
        }
        return this.usersService.sanitize(user);
    }
    async login(payload) {
        const user = await this.validateUser(payload.usernameOrEmail, payload.password);
        return this.generateToken(user);
    }
    async loginUser(user) {
        return this.generateToken(user);
    }
    async logout() {
        return { success: true };
    }
    async issueOAuthToken(dto) {
        if (dto.grantType !== 'password') {
            throw new common_1.BadRequestException('Unsupported grant_type');
        }
        if (!dto.username || !dto.password) {
            throw new common_1.BadRequestException('Missing credentials');
        }
        const user = await this.validateUser(dto.username, dto.password);
        const token = await this.generateToken(user);
        return {
            ...token,
            tokenType: 'Bearer',
            scope: dto.scope,
        };
    }
    async forgotPassword(_dto) {
        return { success: true };
    }
    async resetPassword(_dto) {
        return { success: true };
    }
    async generateToken(user) {
        const payload = { sub: user.id, username: user.username };
        const accessToken = await this.jwtService.signAsync(payload);
        return {
            accessToken,
            user: this.usersService.sanitize(user),
        };
    }
};
exports.AuthService = AuthService;
exports.AuthService = AuthService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [users_service_1.UsersService, jwt_1.JwtService])
], AuthService);
//# sourceMappingURL=auth.service.js.map