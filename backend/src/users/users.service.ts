import { Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from './entities/user.entity';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { hashPassword } from '../common/utils/password.util';
import { randomBytes } from 'crypto';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
  ) {}

  async create(payload: CreateUserDto): Promise<User> {
    const existing = await this.usersRepository.findOne({
      where: [{ email: payload.email }, { username: payload.username }],
      withDeleted: false,
    });
    if (existing) {
      throw new ConflictException('User with same email or username already exists');
    }

    // eslint-disable-next-line no-console
    console.log('UsersService.create hashing password for', payload.username);
    let passwordHash: string;
    try {
      passwordHash = await hashPassword(payload.password);
    } catch (hashErr) {
      // eslint-disable-next-line no-console
      console.error('UsersService.create hash failed', hashErr);
      throw hashErr;
    }
    // eslint-disable-next-line no-console
    console.log('UsersService.create hash complete for', payload.username);
    const user = this.usersRepository.create({
      ...payload,
      passwordHash,
    });
    try {
      // eslint-disable-next-line no-console
      console.log('UsersService.create saving user', { username: user.username, email: user.email });
      const saved = await this.usersRepository.save(user);
      // eslint-disable-next-line no-console
      console.log('UsersService.create saved user', { id: saved.id, email: saved.email, username: saved.username });
      return saved;
    } catch (err: any) {
      // Fallback in case a unique constraint slips past the manual check
      if (err?.code === '23505') {
        throw new ConflictException('User with same email or username already exists');
      }
      // eslint-disable-next-line no-console
      console.error('UsersService.create unexpected error:', err);
      throw err;
    }
  }

  async findAll(): Promise<User[]> {
    return this.usersRepository.find({ order: { username: 'ASC' } });
  }

  async findById(id: string): Promise<User | null> {
    return this.usersRepository.findOne({ where: { id } });
  }

  async findPublicById(id: string): Promise<Partial<User> | null> {
    const user = await this.findById(id);
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return this.sanitizePublic(user);
  }

  async findByEmailOrUsername(identifier: string, includePassword = false): Promise<User | null> {
    const qb = this.usersRepository.createQueryBuilder('user');
    qb.where('user.email = :identifier OR user.username = :identifier', { identifier });
    if (includePassword) {
      qb.addSelect('user.passwordHash');
    }
    return qb.getOne();
  }

  async findByEmail(email: string, includePassword = false): Promise<User | null> {
    const qb = this.usersRepository.createQueryBuilder('user').where('user.email = :email', { email });
    if (includePassword) {
      qb.addSelect('user.passwordHash');
    }
    return qb.getOne();
  }

  async findByOAuth(provider: '42' | 'google', oauthId: string): Promise<User | null> {
    const where =
      provider === '42'
        ? { oauth42Id: oauthId }
        : provider === 'google'
        ? { googleId: oauthId }
        : undefined;
    if (!where) return null;
    return this.usersRepository.findOne({ where });
  }

  private async ensureUniqueUsername(base: string): Promise<string> {
    const clean = base
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '')
      .replace(/_{2,}/g, '_')
      .replace(/-{2,}/g, '-')
      .replace(/^[-_]+|[-_]+$/g, '');
    let candidate = clean || `user${Date.now()}`;
    let counter = 1;
    // Loop until a free username is found
    while (await this.usersRepository.findOne({ where: { username: candidate } })) {
      candidate = `${clean || 'user'}${counter}`;
      counter += 1;
    }
    return candidate;
  }

  async upsertOAuthUser(params: {
    provider: '42' | 'google';
    oauthId: string;
    email?: string;
    username?: string;
    firstName?: string;
    lastName?: string;
    avatarUrl?: string;
  }): Promise<User> {
    const existingByProvider = await this.findByOAuth(params.provider, params.oauthId);
    if (existingByProvider) {
      return existingByProvider;
    }

    let user = params.email ? await this.findByEmail(params.email) : null;
    if (user) {
      if (params.provider === '42') {
        user.oauth42Id = params.oauthId;
      } else {
        user.googleId = params.oauthId;
      }
      if (params.avatarUrl) user.avatarUrl = params.avatarUrl;
      return this.usersRepository.save(user);
    }

    const username = await this.ensureUniqueUsername(
      params.username || (params.email ? params.email.split('@')[0] : `${params.provider}${params.oauthId}`),
    );
    const passwordHash = await hashPassword(randomBytes(16).toString('hex'));
    user = this.usersRepository.create({
      username,
      email: params.email || `${username}@${params.provider}.oauth.local`,
      passwordHash,
      firstName: params.firstName || username,
      lastName: params.lastName || params.provider,
      avatarUrl: params.avatarUrl,
      oauth42Id: params.provider === '42' ? params.oauthId : undefined,
      googleId: params.provider === 'google' ? params.oauthId : undefined,
    });
    return this.usersRepository.save(user);
  }

  async setPasswordResetToken(userId: string, tokenHash: string | null, expires: Date | null) {
    await this.usersRepository.update(
      { id: userId },
      { passwordResetToken: tokenHash, passwordResetExpires: expires },
    );
  }

  async findByResetToken(tokenHash: string): Promise<User | null> {
    return this.usersRepository
      .createQueryBuilder('user')
      .addSelect(['user.passwordResetToken', 'user.passwordResetExpires'])
      .where('user.passwordResetToken = :tokenHash', { tokenHash })
      .getOne();
  }

  async update(id: string, payload: UpdateUserDto): Promise<User> {
    const user = await this.usersRepository.findOne({ where: { id } });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (payload.username && payload.username !== user.username) {
      const existing = await this.usersRepository.findOne({ where: { username: payload.username } });
      if (existing && existing.id !== id) {
        throw new ConflictException('Username already in use');
      }
    }

    if (payload.email && payload.email !== user.email) {
      const existing = await this.usersRepository.findOne({ where: { email: payload.email } });
      if (existing && existing.id !== id) {
        throw new ConflictException('Email already in use');
      }
    }

    const { password, ...rest } = payload;
    if (password) {
      user.passwordHash = await hashPassword(password);
    }

    Object.assign(user, rest);
    return this.usersRepository.save(user);
  }

  sanitize(user: User): Partial<User> {
    const { passwordHash, passwordResetToken, passwordResetExpires, ...rest } = user;
    return rest;
  }

  sanitizePublic(user: User): Partial<User> {
    const { email, oauth42Id, googleId, ...sanitized } = this.sanitize(user);
    return sanitized;
  }
}
