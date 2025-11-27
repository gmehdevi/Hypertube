import { Controller, Get, Param, Post, Body, Query, UseGuards, Res, Headers } from '@nestjs/common';
import { MoviesService } from './movies.service';
import { CreateMovieDto } from './dto/create-movie.dto';
import { QueryMoviesDto } from './dto/query-movies.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { Response } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { User } from '../users/entities/user.entity';

@Controller({
  path: 'movies',
  version: '1',
})
export class MoviesController {
  constructor(private readonly moviesService: MoviesService) {}

  @UseGuards(JwtAuthGuard)
  @Post()
  create(@Body() dto: CreateMovieDto) {
    return this.moviesService.create(dto);
  }

  @UseGuards(JwtAuthGuard)
  @Get()
  findAll(@Query() query: QueryMoviesDto, @CurrentUser() user: User) {
    const lang = query.lang || user?.preferredLanguage;
    return this.moviesService.findAll(query, user?.id, lang);
  }

  @UseGuards(JwtAuthGuard)
  @Get(':id')
  findOne(@Param('id') id: string, @Query('lang') lang: string, @CurrentUser() user: User) {
    const preferredLang = lang || user?.preferredLanguage;
    return this.moviesService.findOne(id, user?.id, preferredLang);
  }

  @UseGuards(JwtAuthGuard)
  @Get(':id/stream')
  stream(@Param('id') id: string, @Res() res: Response, @Headers('range') range?: string, @CurrentUser() user?: User) {
    return this.moviesService.stream(id, res, range, user?.preferredLanguage);
  }

  @UseGuards(JwtAuthGuard)
  @Get(':id/subtitles/:lang')
  async getSubtitle(@Param('id') id: string, @Param('lang') lang: string, @Res() res: Response) {
    return this.moviesService.serveSubtitle(id, lang, res);
  }
}
