"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.UserStatusModule = void 0;
const common_1 = require("@nestjs/common");
const typeorm_1 = require("@nestjs/typeorm");
const user_movie_status_entity_1 = require("./entities/user-movie-status.entity");
const user_status_service_1 = require("./user-status.service");
const user_status_controller_1 = require("./user-status.controller");
let UserStatusModule = class UserStatusModule {
};
exports.UserStatusModule = UserStatusModule;
exports.UserStatusModule = UserStatusModule = __decorate([
    (0, common_1.Module)({
        imports: [typeorm_1.TypeOrmModule.forFeature([user_movie_status_entity_1.UserMovieStatus])],
        providers: [user_status_service_1.UserStatusService],
        controllers: [user_status_controller_1.UserStatusController],
        exports: [user_status_service_1.UserStatusService],
    })
], UserStatusModule);
//# sourceMappingURL=user-status.module.js.map