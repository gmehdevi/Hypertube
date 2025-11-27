import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Comment } from '../../comments/entities/comment.entity';
import { UserMovieStatus } from '../../user-status/entities/user-movie-status.entity';

@Entity('movies')
export class Movie {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  title!: string;

  @Column({ unique: true })
  slug!: string;

  @Column({ type: 'int', nullable: true })
  year?: number;

  @Column({ type: 'decimal', precision: 3, scale: 1, nullable: true })
  rating?: number;

  @Column({ name: 'runtime_minutes', type: 'int', nullable: true })
  runtimeMinutes?: number;

  @Column({ name: 'duration_seconds', type: 'int', nullable: true })
  durationSeconds?: number;

  @Column({ name: 'imdb_id', type: 'varchar', nullable: true })
  imdbId?: string;

  @Column({ name: 'poster_url', type: 'text', nullable: true })
  posterUrl?: string;

  @Column({ name: 'backdrop_url', type: 'text', nullable: true })
  backdropUrl?: string;

  @Column({ type: 'text', nullable: true })
  synopsis?: string;

  @Column({ type: 'text', array: true, nullable: true })
  genres?: string[];

  @Column({ type: 'text', array: true, nullable: true })
  languages?: string[];

  @Column({ type: 'jsonb', nullable: true })
  sources?: Array<{ source: string; id: string; url?: string }>;

  @Column({ type: 'jsonb', nullable: true })
  torrents?: Array<{
    source: string;
    quality?: string;
    type?: string;
    magnet?: string;
    url?: string;
    seeds?: number;
    peers?: number;
    sizeBytes?: number;
  }>;

  @Column({ name: 'subtitle_languages', type: 'text', array: true, nullable: true })
  subtitleLanguages?: string[];

  @Column({ name: 'storage_path', type: 'text', nullable: true })
  storagePath?: string;

  @Column({ name: 'comment_count', type: 'int', default: 0 })
  commentCount!: number;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;

  @OneToMany(() => Comment, (comment) => comment.movie)
  comments?: Comment[];

  @OneToMany(() => UserMovieStatus, (status) => status.movie)
  userStatuses?: UserMovieStatus[];
}
