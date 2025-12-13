import { Controller, Get, Param, UseGuards, Res } from '@nestjs/common';
import { Response } from 'express';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { MoviesService } from '../movies/movies.service';
import { SubtitlesService } from './subtitles.service';

@Controller({
  path: 'subtitles',
  version: '1',
})
export class SubtitlesController {
  constructor(
    private readonly moviesService: MoviesService,
    private readonly subtitlesService: SubtitlesService,
  ) {}

  @UseGuards(JwtAuthGuard)
  @Get(':trackId')
  async getSubtitleTrack(
    @Param('trackId') trackId: string,
    @Res() res: Response,
  ) {
    const decoded = this.subtitlesService.decodeTrackId(trackId);
    if (!decoded || !decoded.movieId) {
      res.status(404).end();
      return;
    }
    // Subtitle retrieval does not require torrent discovery; skip
    // torrent enrichment here to avoid expensive external calls and
    // keep subtitle loads fast.
    const movie = await this.moviesService.findOne(decoded.movieId, undefined, undefined, {
      skipTorrentEnrich: true,
    });
    const file = await this.subtitlesService.getTrackFile(movie, trackId);
    if (!file) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    return res.sendFile(file);
  }
}
