import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserMovieStatus } from './entities/user-movie-status.entity';
import { UserStatusService } from './user-status.service';
import { UserStatusController } from './user-status.controller';

@Module({
  imports: [TypeOrmModule.forFeature([UserMovieStatus])],
  providers: [UserStatusService],
  controllers: [UserStatusController],
  exports: [UserStatusService],
})
export class UserStatusModule {}
