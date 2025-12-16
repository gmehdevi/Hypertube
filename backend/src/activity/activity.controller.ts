import { Controller, Get, Query } from '@nestjs/common';
import { UserStatusService } from '../user-status/user-status.service';
import { MoviesService } from '../movies/movies.service';

@Controller({
  path: 'activity',
  version: '1',
})
export class ActivityController {
  constructor(
    private readonly statusService: UserStatusService,
    private readonly moviesService: MoviesService,
  ) {}

  @Get('favorites')
  async favorites(@Query('limit') limit?: string, @Query('page') page?: string) {
    const numericLimit = limit ? Number.parseInt(limit, 10) : 50;
    const numericPage = page ? Number.parseInt(page, 10) : 1;
    const statuses = await this.statusService.latestFavorites(
      numericLimit || 50,
      numericPage || 1,
    );

    const items = await Promise.all(
      statuses.map(async (status) => {
        let movieTitle: string | undefined;
        let moviePosterUrl: string | undefined;
        let movieSlug: string | undefined;
        try {
          // Community activity only needs basic movie metadata; skip
          // torrent enrichment and per-user status to keep this
          // endpoint fast even when external APIs are slow.
          const movie = await this.moviesService.findOne(status.movieId, undefined, undefined, {
            skipTorrentEnrich: true,
          });
          if (movie) {
            movieTitle = movie.title;
            moviePosterUrl = movie.posterUrl || undefined;
            movieSlug = movie.slug || undefined;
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
          movieSlug: movieSlug ?? undefined,
        };
      }),
    );

    return items;
  }
}
