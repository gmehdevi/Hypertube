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
      res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
      return res.status(200).send('WEBVTT\n\n');
    }
    // Subtitle retrieval does not require torrent discovery; skip
    // torrent enrichment here to avoid expensive external calls and
    // keep subtitle loads fast.
    const movie = await this.moviesService.findOne(decoded.movieId, undefined, undefined, {
      skipTorrentEnrich: true,
    });
    const file = await this.subtitlesService.getTrackFile(movie, trackId);
    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    if (!file) {
      // When a subtitle file cannot be retrieved (network/API issues or
      // stale OpenSubtitles entries), return a minimal valid WEBVTT
      // response instead of a 404 so the player never sees a missing
      // resource. The track will simply render no cues.
      return res.status(200).send('WEBVTT\n\n');
    }
    return res.sendFile(file);
  }
}
