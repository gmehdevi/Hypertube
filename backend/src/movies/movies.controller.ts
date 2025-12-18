import { Controller, Get, Param, Query, UseGuards, Res, Headers, Post, Delete, Body } from '@nestjs/common';
import { MoviesService } from './movies.service';
import { QueryMoviesDto } from './dto/query-movies.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../common/guards/optional-jwt-auth.guard';
import { Response } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { User } from '../users/entities/user.entity';

@Controller({
	path: 'movies',
	version: '1',
})
export class MoviesController {
	constructor(private readonly moviesService: MoviesService) { }

	@UseGuards(OptionalJwtAuthGuard)
	@Get()
	findAll(@Query() query: QueryMoviesDto, @CurrentUser() user: User | null) {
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
	@Get(':id/stream.m3u8')
	streamHls(
		@Param('id') id: string,
		@Res() res: Response,
		@Query('lang') lang?: string,
		@Query('torrentIndex') torrentIndex?: string,
		@Query('token') token?: string,
		@Headers('authorization') authHeader?: string,
		@CurrentUser() user?: User,
	) {
		const index =
			typeof torrentIndex === 'string' && torrentIndex !== ''
				? Number.parseInt(torrentIndex, 10)
				: undefined;

		// Extraire le token pour l'injecter dans les URLs des segments HLS
		// Le token peut venir de ?token= ou du header Authorization Bearer
		let authToken = token;
		if (!authToken && authHeader?.startsWith('Bearer ')) {
			authToken = authHeader.substring(7);
		}

		return this.moviesService.streamHls(
			id,
			res,
			lang || user?.preferredLanguage,
			index,
			user?.id,
			authToken,
		);
	}

	@UseGuards(JwtAuthGuard)
	@Get(':id/stream/check')
	streamCheck(
		@Param('id') id: string,
		@Query('lang') lang: string,
		@Query('torrentIndex') torrentIndex?: string,
		@CurrentUser() user?: User,
	) {
		const index =
			typeof torrentIndex === 'string' && torrentIndex !== ''
				? Number.parseInt(torrentIndex, 10)
				: undefined;

		return this.moviesService.streamCheck(id, user?.id, lang || user?.preferredLanguage, index);
	}

	@UseGuards(JwtAuthGuard)
	@Get(':id/stream/:segment')
	streamHlsSegment(
		@Param('id') id: string,
		@Param('segment') segment: string,
		@Res() res: Response,
		@Query('torrentIndex') torrentIndex?: string,
		@CurrentUser() user?: User,
	) {
		const index =
			typeof torrentIndex === 'string' && torrentIndex !== ''
				? Number.parseInt(torrentIndex, 10)
				: undefined;

		return this.moviesService.streamHlsSegment(
			id,
			segment,
			res,
			user?.preferredLanguage,
			index,
			user?.id,
		);
	}

	@UseGuards(JwtAuthGuard)
	@Get(':id/stream')
	stream(
		@Param('id') id: string,
		@Res() res: Response,
		@Headers('range') range?: string,
		@Query('torrentIndex') torrentIndex?: string,
		@CurrentUser() user?: User,
	) {
		const index =
			typeof torrentIndex === 'string' && torrentIndex !== ''
				? Number.parseInt(torrentIndex, 10)
				: undefined;
		return this.moviesService.stream(
			id,
			res,
			range,
			index,
			user?.id,
		);
	}

	@UseGuards(JwtAuthGuard)
	@Get(':id/subtitles')
	async listSubtitles(
		@Param('id') id: string,
		@Query('lang') lang: string,
	) {
		return this.moviesService.listSubtitles(id, lang);
	}

	@UseGuards(JwtAuthGuard)
	@Post(':id/torrent-activity')
	async activateTorrentActivity(
		@Param('id') id: string,
		@Body('torrentIndex') torrentIndex: number,
		@CurrentUser() user: User,
		@Query('lang') lang?: string,
	) {
		return this.moviesService.activateTorrentActivity(
			id,
			user.id,
			Number(torrentIndex),
			lang || user.preferredLanguage,
		);
	}

	@UseGuards(JwtAuthGuard)
	@Delete(':id/torrent-activity/:hash')
	async deactivateTorrentActivity(
		@Param('id') id: string,
		@Param('hash') hash: string,
		@CurrentUser() user: User,
	) {
		return this.moviesService.deactivateTorrentActivity(id, user.id, hash);
	}
}
