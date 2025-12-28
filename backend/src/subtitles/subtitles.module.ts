import { Module, forwardRef } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { SubtitlesService } from './subtitles.service';
import { SubtitlesController } from './subtitles.controller';
import { MoviesModule } from '../movies/movies.module';

@Module({
  imports: [
    ConfigModule,
    forwardRef(() => MoviesModule),
  ],
  providers: [SubtitlesService],
  controllers: [SubtitlesController],
  exports: [SubtitlesService], 
})
export class SubtitlesModule {}
