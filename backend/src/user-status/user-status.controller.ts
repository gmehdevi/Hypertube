import { Body, Controller, Get, Param, Patch, UseGuards } from '@nestjs/common';
import { UserStatusService } from './user-status.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { User } from '../users/entities/user.entity';
import { UpdateStatusDto } from './dto/update-status.dto';

@Controller({
  path: 'movies/:movieId/status',
  version: '1',
})
export class UserStatusController {
  constructor(private readonly statusService: UserStatusService) {}

  @UseGuards(JwtAuthGuard)
  @Get()
  getStatus(@Param('movieId') movieId: string, @CurrentUser() user: User) {
    return this.statusService.forUserAndMovie(user.id, movieId);
  }

  @UseGuards(JwtAuthGuard)
  @Patch()
  updateStatus(
    @Param('movieId') movieId: string,
    @Body() dto: UpdateStatusDto,
    @CurrentUser() user: User,
  ) {
    return this.statusService.upsert(user, { ...dto, movieId });
  }
}
