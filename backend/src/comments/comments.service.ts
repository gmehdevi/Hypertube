import { Injectable, NotFoundException, ForbiddenException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Comment } from './entities/comment.entity';
import { Movie } from '../movies/entities/movie.entity';
import { User } from '../users/entities/user.entity';
import { MoviesService } from '../movies/movies.service';
import { isUUID } from 'class-validator';
import type { CommentDTO, CommentCreatePayload, CommentUpdatePayload, UserPublic } from '@hypertube/shared/types';

@Injectable()
export class CommentsService {
  constructor(
    @InjectRepository(Comment)
    private readonly commentsRepository: Repository<Comment>,
    @InjectRepository(Movie)
    private readonly moviesRepository: Repository<Movie>,
    private readonly moviesService: MoviesService,
  ) {}

  async create(dto: CommentCreatePayload, author: User): Promise<CommentDTO> {
    const movie = await this.ensureMovieEntity(dto.movieId);
    const comment = this.commentsRepository.create({
      content: dto.comment,
      movie,
      author,
    });
    const saved = await this.commentsRepository.save(comment);
    await this.moviesRepository.increment({ id: movie.id }, 'commentCount', 1);
    return this.toDto({ ...saved, movie, author } as Comment);
  }

  async findLatest(limit = 50, page = 1): Promise<CommentDTO[]> {
    const safeLimit = Math.max(1, Math.min(limit, 200));
    const safePage = page > 0 ? page : 1;
    const skip = (safePage - 1) * safeLimit;

    const comments = await this.commentsRepository.find({
      order: { createdAt: 'DESC' },
      take: safeLimit,
      skip,
      relations: ['movie', 'author'],
    });
    return comments.map((c) => this.toDto(c));
  }

  async findOne(id: string): Promise<CommentDTO> {
    const comment = await this.commentsRepository.findOne({ where: { id }, relations: ['movie', 'author'] });
    if (!comment) {
      throw new NotFoundException('Comment not found');
    }
    return this.toDto(comment);
  }

  async findByMovie(movieId: string): Promise<CommentDTO[]> {
    const qb = this.commentsRepository
      .createQueryBuilder('comment')
      .leftJoinAndSelect('comment.author', 'author')
      .leftJoinAndSelect('comment.movie', 'movie')
      .orderBy('comment.createdAt', 'DESC')
      .limit(200);

    qb.andWhere(
      '(movie.slug = :movieSlug OR movie.imdbId = :movieSlug OR CAST(movie.id AS text) = :movieSlug)',
      { movieSlug: movieId },
    );

    const comments = await qb.getMany();
    return comments.map((c) => this.toDto(c));
  }

  async update(id: string, dto: CommentUpdatePayload, user: User): Promise<CommentDTO> {
    const comment = await this.commentsRepository.findOne({ where: { id }, relations: ['author', 'movie'] });
    if (!comment) {
      throw new NotFoundException('Comment not found');
    }
    if (comment.author.id !== user.id) {
      throw new ForbiddenException();
    }
    comment.content = dto.comment;
    const saved = await this.commentsRepository.save(comment);
    return this.toDto(saved);
  }

  async remove(id: string, user: User): Promise<void> {
    const comment = await this.commentsRepository.findOne({ where: { id }, relations: ['author', 'movie'] });
    if (!comment) {
      throw new NotFoundException('Comment not found');
    }
    if (comment.author.id !== user.id) {
      throw new ForbiddenException();
    }
    await this.commentsRepository.delete(id);
    await this.moviesRepository.decrement({ id: comment.movie.id }, 'commentCount', 1);
  }

  private toDto(comment: Comment): CommentDTO {
    if (!comment.movie) {
      throw new NotFoundException('Movie not found for comment');
    }
    return {
      id: comment.id,
      movieId: comment.movie.id,
      author: this.toUserPublic(comment.author),
      content: comment.content,
      createdAt: comment.createdAt.toISOString(),
      updatedAt: comment.updatedAt?.toISOString(),
      movieTitle: comment.movie.title,
      movieSlug: comment.movie.slug,
      moviePosterUrl: comment.movie.posterUrl ?? null,
    };
  }

  private toUserPublic(user?: User | null): UserPublic {
    if (!user) {
      throw new NotFoundException('Author not found');
    }
    return {
      id: user.id,
      username: user.username,
      avatarUrl: user.avatarUrl ?? null,
    };
  }

  private async ensureMovieEntity(movieId: string): Promise<Movie> {
    if (!movieId) {
      throw new NotFoundException('Movie not found');
    }
    let movie: Movie | null = null;

    if (isUUID(movieId)) {
      movie = await this.moviesRepository.findOne({ where: { id: movieId } });
      if (movie) return movie;
    }

    movie =
      (await this.moviesRepository.findOne({ where: { imdbId: movieId } })) ||
      (await this.moviesRepository.findOne({ where: { slug: movieId } }));
    if (movie) return movie;

    const external = await this.moviesService.findOne(movieId);
    if (!external) {
      throw new NotFoundException('Movie not found');
    }
    const toSave: Partial<Movie> = {
      title: external.title,
      slug: movieId,
      year: external.year,
      rating: external.rating,
      runtimeMinutes: external.runtimeMinutes,
      durationSeconds: external.durationSeconds,
      imdbId: external.imdbId,
      posterUrl: external.posterUrl,
      backdropUrl: external.backdropUrl,
      synopsis: external.synopsis,
      genres: external.genres,
      languages: external.languages,
      sources: external.sources,
      torrents: external.torrents,
      subtitleLanguages: external.subtitleLanguages,
    };
    
    const saved = await this.moviesRepository.save(this.moviesRepository.create(toSave));
    return saved;
  }
}
