import { Controller, Get, Query } from '@nestjs/common';
import { CommentsService } from '../comments/comments.service';
import { UserStatusService } from '../user-status/user-status.service';
import { MoviesService } from '../movies/movies.service';

@Controller({
  path: 'activity',
  version: '1',
})
export class ActivityController {
  constructor(
    private readonly commentsService: CommentsService,
    private readonly statusService: UserStatusService,
    private readonly moviesService: MoviesService,
  ) {}

  @Get('favorites')
  async favorites(@Query('limit') limit?: string) {
    const numericLimit = limit ? parseInt(limit, 10) : 50;
    const statuses = await this.statusService.latestFavorites(numericLimit || 50);

    const items = await Promise.all(
      statuses.map(async (status) => {
        let movieTitle: string | undefined;
        let moviePosterUrl: string | undefined;
        try {
          const movie = await this.moviesService.findOne(status.movieId);
          if (movie) {
            movieTitle = movie.title;
            moviePosterUrl = movie.posterUrl || undefined;
          }
        } catch {
          // ignore lookup failures
        }
        return {
          movieId: status.movieId,
          user: {
            id: status.user.id,
            username: status.user.username,
            avatarUrl: status.user.avatarUrl ?? null,
          },
          favoriteAt: status.lastWatchedAt?.toISOString() || null,
          movieTitle,
          moviePosterUrl: moviePosterUrl ?? null,
        };
      }),
    );

    return items;
  }
}

