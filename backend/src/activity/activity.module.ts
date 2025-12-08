import { Module } from '@nestjs/common';
import { CommentsModule } from '../comments/comments.module';
import { UserStatusModule } from '../user-status/user-status.module';
import { MoviesModule } from '../movies/movies.module';
import { ActivityController } from './activity.controller';

@Module({
  imports: [CommentsModule, UserStatusModule, MoviesModule],
  controllers: [ActivityController],
})
export class ActivityModule {}

