import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { Movie } from '../../movies/entities/movie.entity';

@Entity('user_movie_status')
export class UserMovieStatus {
  @PrimaryColumn({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @PrimaryColumn({ name: 'movie_id', type: 'uuid' })
  movieId!: string;

  @ManyToOne(() => User, (user) => user.movieStatuses, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: User;

  @ManyToOne(() => Movie, (movie) => movie.userStatuses, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'movie_id' })
  movie!: Movie;

  @Column({ default: false })
  watched!: boolean;

  @Column({ name: 'progress_seconds', type: 'int', nullable: true })
  progressSeconds?: number | null;

  @Column({ name: 'last_watched_at', type: 'timestamptz', nullable: true })
  lastWatchedAt?: Date | null;
}
