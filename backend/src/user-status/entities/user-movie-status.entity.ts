import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { User } from '../../users/entities/user.entity';

@Entity('user_movie_status')
export class UserMovieStatus {
  @PrimaryColumn({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @PrimaryColumn({ name: 'movie_id', type: 'text' })
  movieId!: string;

  @ManyToOne(() => User, (user) => user.movieStatuses, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: User;

  @Column({ default: false })
  watched!: boolean;

  @Column({ name: 'favorite', type: 'boolean', default: false })
  favorite!: boolean;

  @Column({ name: 'progress_seconds', type: 'int', nullable: true })
  progressSeconds?: number | null;

  @Column({ name: 'watch_time_seconds', type: 'int', default: 0 })
  watchTimeSeconds!: number;

  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt?: Date | null;

  @Column({ name: 'watch_count', type: 'int', default: 0 })
  watchCount!: number;

  @Column({ name: 'last_watched_at', type: 'timestamptz', nullable: true })
  lastWatchedAt?: Date | null;
}
