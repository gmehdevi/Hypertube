#!/usr/bin/env node

/**
 * Seed script to populate the database with fake users (and later
 * movies, comments, favorites, and playback stats).
 *
 * Usage:
 *   node scripts/seed-demo-data.js --users 25
 *
 * This script is written in plain JS but uses ts-node to load the
 * existing TypeScript entities and utilities.
 */

/* eslint-disable @typescript-eslint/no-var-requires */
require('ts-node/register/transpile-only');
require('reflect-metadata');

const { faker } = require('@faker-js/faker');
const dataSource = require('../ormconfig').default;
const { User } = require('../src/users/entities/user.entity');
const { hashPassword } = require('../src/common/utils/password.util');
const { Movie } = require('../src/movies/entities/movie.entity');
const { UserMovieStatus } = require('../src/user-status/entities/user-movie-status.entity');
const { Comment } = require('../src/comments/entities/comment.entity');
const {
  popularArchiveDocs,
  archiveDocToMovie,
} = require('../src/movies/archive.provider');

function parseArgs(argv) {
  const args = {
    users: 10,
  };

  const raw = argv.slice(2);
  for (let i = 0; i < raw.length; i += 1) {
    const arg = raw[i];
    if ((arg === '--users' || arg === '-u') && raw[i + 1]) {
      const value = Number.parseInt(raw[i + 1], 10);
      if (Number.isFinite(value) && value > 0) {
        args.users = value;
      }
      i += 1;
    }
  }

  return args;
}

async function createRandomUsers(userRepo, count) {
  const created = [];

  for (let i = 0; i < count; i += 1) {
    const firstName = faker.person.firstName();
    const lastName = faker.person.lastName();
    const usernameRaw = faker.internet.username({ firstName, lastName });
    const username = usernameRaw.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32) || `user${Date.now()}${i}`;
    const email = faker.internet.email({ firstName, lastName }).toLowerCase();

    const password = faker.internet.password({ length: 12, memorable: false });
    const passwordHash = await hashPassword(password);

    const preferredLanguage = faker.helpers.arrayElement(['en', 'fr']);
    const bio = faker.lorem.sentence();

    const avatarUrl = `https://api.dicebear.com/9.x/identicon/svg?seed=${encodeURIComponent(
      username,
    )}`;

    const user = userRepo.create({
      username,
      email,
      passwordHash,
      firstName,
      lastName,
      preferredLanguage,
      bio,
      avatarUrl,
    });

    try {
      const saved = await userRepo.save(user);
      created.push({ user: saved, password });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(
        `Failed to create user ${username} <${email}>:`,
        err?.message || String(err),
      );
    }
  }

  return created;
}

async function seedMovies(movieRepo) {
  // Fetch a small pool of popular Internet Archive movies with
  // torrents available so they are valid for streaming and activity.
  const docs = await popularArchiveDocs({
    page: 1,
    rows: 40,
    collections: [],
    minYear: 1920,
    maxYear: undefined,
    genre: undefined,
    sortBy: 'rating',
    order: 'DESC',
    lang: 'en',
    requireTorrent: true,
  });

  const movies = [];
  for (const doc of docs.slice(0, 20)) {
    const mapped = archiveDocToMovie(doc);
    const entity = movieRepo.create({
      title: mapped.title,
      slug: mapped.id,
      year: mapped.year,
      rating: typeof mapped.rating === 'number' ? mapped.rating : null,
      runtimeMinutes: mapped.runtimeMinutes,
      durationSeconds: mapped.durationSeconds,
      imdbId: mapped.imdbId,
      posterUrl: mapped.posterUrl,
      backdropUrl: mapped.backdropUrl,
      synopsis: mapped.synopsis,
      genres: mapped.genres,
      languages: mapped.languages,
      sources: mapped.sources,
      torrents: mapped.torrents || null,
      subtitleLanguages: mapped.subtitleLanguages,
      commentCount: 0,
    });
    try {
      const saved = await movieRepo.save(entity);
      movies.push(saved);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(
        `Failed to persist seed movie ${mapped.title}:`,
        err?.message || String(err),
      );
    }
  }

  return movies;
}

async function seedStatusesAndComments(userRepo, movieRepo, statusRepo, commentRepo, users, movies) {
  if (!movies.length || !users.length) {
    return;
  }

  const now = new Date();

  for (const { user } of users) {
    // Pick a handful of movies per user.
    const sampleMovies = faker.helpers.arrayElements(
      movies,
      faker.number.int({ min: 3, max: Math.min(8, movies.length) }),
    );

    if (!sampleMovies.length) continue;

    let favoriteAssigned = false;

    for (let index = 0; index < sampleMovies.length; index += 1) {
      const movie = sampleMovies[index];

      const watched = faker.datatype.boolean();
      const favorite =
        index === 0 ? true : faker.datatype.boolean(); // ensure at least one favorite

      const totalSeconds = (movie.runtimeMinutes || 90) * 60;
      const progressSeconds = watched
        ? totalSeconds
        : faker.number.int({ min: 60, max: Math.max(600, totalSeconds - 60) });

      const watchCount = watched ? faker.number.int({ min: 1, max: 3 }) : 0;

      const lastWatchedAt = new Date(
        now.getTime() - faker.number.int({ min: 0, max: 60 }) * 24 * 60 * 60 * 1000,
      );

      const status = statusRepo.create({
        userId: user.id,
        movieId: movie.id,
        watched,
        favorite,
        progressSeconds,
        watchTimeSeconds: Math.min(progressSeconds, totalSeconds),
        completedAt: watched ? lastWatchedAt : null,
        watchCount,
        lastWatchedAt,
      });

      try {
        await statusRepo.save(status);
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error(
          `Failed to seed status for user=${user.id} movie=${movie.id}:`,
          err?.message || String(err),
        );
      }

      if (favorite) {
        favoriteAssigned = true;
      }
    }

    // Ensure at least one favorite exists per user.
    if (!favoriteAssigned) {
      const movie = sampleMovies[0];
      try {
        await statusRepo.save(
          statusRepo.create({
            userId: user.id,
            movieId: movie.id,
            watched: false,
            favorite: true,
            watchTimeSeconds: 0,
            watchCount: 0,
            lastWatchedAt: now,
          }),
        );
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error(
          `Failed to seed fallback favorite for user=${user.id} movie=${movie.id}:`,
          err?.message || String(err),
        );
      }
    }

    // Seed a few comments per user across random movies.
    const commentMovies = faker.helpers.arrayElements(
      movies,
      faker.number.int({ min: 1, max: Math.min(3, movies.length) }),
    );

    for (const movie of commentMovies) {
      const content = faker.lorem.sentences({ min: 1, max: 3 });
      const comment = commentRepo.create({
        movie,
        author: user,
        content,
      });
      try {
        await commentRepo.save(comment);
        await movieRepo.increment({ id: movie.id }, 'commentCount', 1);
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error(
          `Failed to seed comment for user=${user.id} movie=${movie.id}:`,
          err?.message || String(err),
        );
      }
    }
  }
}

async function main() {
  const args = parseArgs(process.argv);
  // eslint-disable-next-line no-console
  console.log(`Seeding ${args.users} random users…`);

  await dataSource.initialize();
  const userRepo = dataSource.getRepository(User);
  const movieRepo = dataSource.getRepository(Movie);
  const statusRepo = dataSource.getRepository(UserMovieStatus);
  const commentRepo = dataSource.getRepository(Comment);

  const users = await createRandomUsers(userRepo, args.users);

  // Seed a small pool of movies backed by Internet Archive entries,
  // then generate favorites, playback stats and comments so that the
  // community activity and stats views have meaningful data.
  const movies = await seedMovies(movieRepo);
  await seedStatusesAndComments(userRepo, movieRepo, statusRepo, commentRepo, users, movies);

  // In a future iteration, this script will:
  // - Fetch a pool of Internet Archive movies.
  // - Persist Movie entities for catalog entries.
  // - Generate UserMovieStatus rows for favorites, watch progress,
  //   watch time, and completed movies.
  // - Create Comment entities linked to movies and users.

  // eslint-disable-next-line no-console
  console.log('\nSample login accounts (first 10):');
  users.slice(0, 10).forEach(({ user, password }, index) => {
    // eslint-disable-next-line no-console
    console.log(
      `${index + 1}. username = ${user.username}  email = ${user.email}  password = ${password}`,
    );
  });

  await dataSource.destroy();

  // eslint-disable-next-line no-console
  console.log(`\nDone. Created ${users.length} users total.`);
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('Seed script failed:', err?.message || err);
  process.exit(1);
});
