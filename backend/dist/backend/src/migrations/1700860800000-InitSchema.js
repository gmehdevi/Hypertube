"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.InitSchema1700860800000 = void 0;
class InitSchema1700860800000 {
    constructor() {
        this.name = 'InitSchema1700860800000';
    }
    async up(queryRunner) {
        await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "pgcrypto"`);
        await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);
        await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "users" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "username" varchar NOT NULL UNIQUE,
        "email" varchar NOT NULL UNIQUE,
        "password_hash" varchar NOT NULL,
        "first_name" varchar NULL,
        "last_name" varchar NULL,
        "avatar_url" varchar NULL,
        "bio" text NULL,
        "preferred_language" varchar(8) NULL,
        "oauth_42_id" varchar NULL,
        "google_id" varchar NULL,
        "password_reset_token" varchar NULL,
        "password_reset_expires" timestamptz NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now()
      );
    `);
        await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "movies" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "title" varchar NOT NULL,
        "slug" varchar NOT NULL UNIQUE,
        "year" integer NULL,
        "rating" numeric(3,1) NULL,
        "runtime_minutes" integer NULL,
        "duration_seconds" integer NULL,
        "imdb_id" varchar NULL,
        "poster_url" varchar NULL,
        "backdrop_url" varchar NULL,
        "synopsis" text NULL,
        "genres" text[] NULL,
        "languages" text[] NULL,
        "sources" jsonb NULL,
        "torrents" jsonb NULL,
        "subtitle_languages" text[] NULL,
        "storage_path" varchar NULL,
        "comment_count" integer NOT NULL DEFAULT 0,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now()
      );
    `);
        await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "comments" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "movie_id" uuid NOT NULL,
        "author_id" uuid NOT NULL,
        "content" text NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "fk_comments_movie" FOREIGN KEY ("movie_id") REFERENCES "movies" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_comments_author" FOREIGN KEY ("author_id") REFERENCES "users" ("id") ON DELETE CASCADE
      );
    `);
        await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_comments_movie" ON "comments" ("movie_id");`);
        await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_comments_author" ON "comments" ("author_id");`);
        await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "user_movie_status" (
        "user_id" uuid NOT NULL,
        "movie_id" uuid NOT NULL,
        "watched" boolean NOT NULL DEFAULT false,
        "progress_seconds" integer NULL,
        "last_watched_at" timestamptz NULL,
        CONSTRAINT "pk_user_movie_status" PRIMARY KEY ("user_id", "movie_id"),
        CONSTRAINT "fk_status_user" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE,
        CONSTRAINT "fk_status_movie" FOREIGN KEY ("movie_id") REFERENCES "movies" ("id") ON DELETE CASCADE
      );
    `);
        await queryRunner.query(`CREATE INDEX IF NOT EXISTS "idx_status_movie" ON "user_movie_status" ("movie_id");`);
    }
    async down(queryRunner) {
        await queryRunner.query(`DROP INDEX IF EXISTS "idx_status_movie";`);
        await queryRunner.query(`DROP TABLE IF EXISTS "user_movie_status";`);
        await queryRunner.query(`DROP INDEX IF EXISTS "idx_comments_author";`);
        await queryRunner.query(`DROP INDEX IF EXISTS "idx_comments_movie";`);
        await queryRunner.query(`DROP TABLE IF EXISTS "comments";`);
        await queryRunner.query(`DROP TABLE IF EXISTS "movies";`);
        await queryRunner.query(`DROP TABLE IF EXISTS "users";`);
    }
}
exports.InitSchema1700860800000 = InitSchema1700860800000;
//# sourceMappingURL=1700860800000-InitSchema.js.map