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
exports.UserStatusController = void 0;
const common_1 = require("@nestjs/common");
const user_status_service_1 = require("./user-status.service");
const jwt_auth_guard_1 = require("../common/guards/jwt-auth.guard");
const current_user_decorator_1 = require("../common/decorators/current-user.decorator");
const user_entity_1 = require("../users/entities/user.entity");
const update_status_dto_1 = require("./dto/update-status.dto");
let UserStatusController = class UserStatusController {
    constructor(statusService) {
        this.statusService = statusService;
    }
    getStatus(movieId, user) {
        return this.statusService.forUserAndMovie(user.id, movieId);
    }
    updateStatus(movieId, dto, user) {
        return this.statusService.upsert(user, { ...dto, movieId });
    }
};
exports.UserStatusController = UserStatusController;
__decorate([
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    (0, common_1.Get)(),
    __param(0, (0, common_1.Param)('movieId')),
    __param(1, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, user_entity_1.User]),
    __metadata("design:returntype", void 0)
], UserStatusController.prototype, "getStatus", null);
__decorate([
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    (0, common_1.Patch)(),
    __param(0, (0, common_1.Param)('movieId')),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, current_user_decorator_1.CurrentUser)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, update_status_dto_1.UpdateStatusDto,
        user_entity_1.User]),
    __metadata("design:returntype", void 0)
], UserStatusController.prototype, "updateStatus", null);
exports.UserStatusController = UserStatusController = __decorate([
    (0, common_1.Controller)({
        path: 'movies/:movieId/status',
        version: '1',
    }),
    __metadata("design:paramtypes", [user_status_service_1.UserStatusService])
], UserStatusController);
//# sourceMappingURL=user-status.controller.js.map